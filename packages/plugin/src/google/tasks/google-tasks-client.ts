import * as v from "valibot";
import type { HttpClient } from "../../shared/types.ts";
import { GoogleApi, GoogleApiError } from "../google-api.ts";
import {
  arrayOfValid,
  optionalText,
  parseOrUndefined,
  textOrEmpty,
} from "../../shared/valibot.ts";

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

/** The fields Oogle writes. `null` clears a field. */
export interface GoogleTaskPatch {
  title: string;
  notes: string;
  status: "needsAction" | "completed";
  /** RFC 3339 midnight UTC of the due date. */
  due: string | null;
  /** Cleared when reopening; Google sets it when completing. */
  completed?: null;
}

/** Google's alias for the user's default task list. */
export const DEFAULT_TASK_LIST_ID = "@default";

/** One account's task lists and tasks. */
export class GoogleTasksClient {
  private readonly api: GoogleApi;

  constructor({
    http,
  }: {
    /** Already sends the account's access token, see `withAccessToken`. */
    http: HttpClient;
  }) {
    this.api = new GoogleApi({
      apiName: "Google Tasks",
      http,
      pageSize: 100,
    });
  }

  public listTaskLists(): Promise<GoogleTaskList[]> {
    return this.api.getAllPages({
      url: new URL(`${GOOGLE_TASKS_API_URL}/users/@me/lists`),
      parseItem: parseGoogleTaskList,
    });
  }

  /** Accepts `DEFAULT_TASK_LIST_ID`, returning the list's real id. */
  public async getTaskList(taskListId: string): Promise<GoogleTaskList> {
    const taskList = parseGoogleTaskList(
      await this.api.requestJson({
        url: `${GOOGLE_TASKS_API_URL}/users/@me/lists/${encodeURIComponent(taskListId)}`,
      }),
    );
    if (!taskList) {
      throw this.api.malformedAnswer("the task list");
    }
    return taskList;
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
    return this.api.getAllPages({ url, parseItem: parseGoogleTask });
  }

  public async getTask({
    taskListId,
    taskId,
  }: {
    taskListId: string;
    taskId: string;
  }): Promise<GoogleTask> {
    return this.parseTask(
      await this.api.requestJson({ url: taskUrl({ taskListId, taskId }) }),
    );
  }

  /** Returns the task as Google stored it. */
  public async patchTask({
    taskListId,
    taskId,
    patch,
  }: {
    taskListId: string;
    taskId: string;
    patch: GoogleTaskPatch;
  }): Promise<GoogleTask> {
    return this.parseTask(
      await this.api.requestJson({
        url: taskUrl({ taskListId, taskId }),
        method: "PATCH",
        jsonBody: patch,
      }),
    );
  }

  /** Creates a task, as a subtask when `parentTaskId` is set. */
  public async insertTask({
    taskListId,
    parentTaskId,
    fields,
  }: {
    taskListId: string;
    parentTaskId?: string | undefined;
    fields: GoogleTaskPatch;
  }): Promise<GoogleTask> {
    const url = new URL(
      `${GOOGLE_TASKS_API_URL}/lists/${encodeURIComponent(taskListId)}/tasks`,
    );
    if (parentTaskId) url.searchParams.set("parent", parentTaskId);
    return this.parseTask(
      await this.api.requestJson({
        url: url.href,
        method: "POST",
        jsonBody: fields,
      }),
    );
  }

  /**
   * Moves a task under `parentTaskId`, or to the top level without it, and to
   * `destinationTaskListId` when set. The task keeps its id.
   */
  public async moveTask({
    taskListId,
    taskId,
    parentTaskId,
    destinationTaskListId,
  }: {
    taskListId: string;
    taskId: string;
    parentTaskId?: string | undefined;
    destinationTaskListId?: string | undefined;
  }): Promise<GoogleTask> {
    const url = new URL(`${taskUrl({ taskListId, taskId })}/move`);
    if (parentTaskId) url.searchParams.set("parent", parentTaskId);
    if (destinationTaskListId) {
      url.searchParams.set("destinationTasklist", destinationTaskListId);
    }
    return this.parseTask(
      await this.api.requestJson({ url: url.href, method: "POST" }),
    );
  }

  /** A task that is already gone counts as deleted. */
  public async deleteTask({
    taskListId,
    taskId,
  }: {
    taskListId: string;
    taskId: string;
  }): Promise<void> {
    try {
      await this.api.requestJson({
        url: taskUrl({ taskListId, taskId }),
        method: "DELETE",
      });
    } catch (error) {
      if (error instanceof GoogleApiError && error.isGone) return;
      throw error;
    }
  }

  /** The task in an answer; throws when it doesn't look like one. */
  private parseTask(json: unknown): GoogleTask {
    const task = parseGoogleTask(json);
    if (!task) throw this.api.malformedAnswer("the task");
    return task;
  }
}

function taskUrl({
  taskListId,
  taskId,
}: {
  taskListId: string;
  taskId: string;
}): string {
  return `${GOOGLE_TASKS_API_URL}/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(taskId)}`;
}

function parseGoogleTaskList(item: unknown): GoogleTaskList | undefined {
  return parseOrUndefined(GOOGLE_TASK_LIST_SCHEMA, item);
}

/** Skips items without the fields every task has. */
function parseGoogleTask(item: unknown): GoogleTask | undefined {
  return parseOrUndefined(GOOGLE_TASK_SCHEMA, item);
}

const GOOGLE_TASK_LIST_SCHEMA = v.object({
  id: v.string(),
  title: textOrEmpty,
});

const GOOGLE_TASK_LINK_SCHEMA = v.pipe(
  v.object({ link: v.string(), type: optionalText, description: optionalText }),
  v.transform(({ link, type, description }): GoogleTaskLink => ({
    type: type ?? "",
    description: description ?? "",
    link,
  })),
);

/** A task from the API, in Oogle's shape. Google blanks or leaves out fields. */
const GOOGLE_TASK_SCHEMA = v.pipe(
  v.object({
    id: v.string(),
    updated: v.string(),
    title: optionalText,
    notes: optionalText,
    status: v.optional(v.unknown()),
    due: optionalText,
    completed: optionalText,
    parent: optionalText,
    deleted: v.optional(v.unknown()),
    links: arrayOfValid(GOOGLE_TASK_LINK_SCHEMA),
    webViewLink: optionalText,
  }),
  v.transform((task): GoogleTask => ({
    id: task.id,
    title: task.title ?? "",
    notes: task.notes,
    status: task.status === "completed" ? "completed" : "needsAction",
    due: task.due,
    completedAt: task.completed,
    updated: task.updated,
    parent: task.parent,
    deleted: task.deleted === true,
    links: task.links,
    webViewLink: task.webViewLink,
  })),
);

const GOOGLE_TASKS_API_URL = "https://tasks.googleapis.com/tasks/v1";
