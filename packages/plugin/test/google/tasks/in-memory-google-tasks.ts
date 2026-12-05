import type { HttpRequest, HttpResponse } from "../../../src/shared/types.ts";

/**
 * One account's Google Tasks, in memory, answering the Tasks API calls Oogle
 * makes. Pass `handle` to `FakeHttpClient.handle`. Changes stamp `updated`
 * with `Date.now()`, so tests control it with fake timers.
 */
export class InMemoryGoogleTasks {
  private readonly lists: StoredList[] = [];
  private nextId = 1;

  readonly handle = (request: HttpRequest): Promise<HttpResponse> =>
    Promise.resolve(this.answer(request));

  addList(id: string, title: string): this {
    this.lists.push({ id, title, tasks: [] });
    return this;
  }

  /** Adds or changes a task, as if edited in Google. */
  put(listId: string, task: Partial<StoredTask> & { id: string }): StoredTask {
    const list = this.list(listId);
    const existing = list?.tasks.find(({ id }) => id === task.id);
    const stored: StoredTask = {
      title: "",
      status: "needsAction",
      deleted: false,
      ...existing,
      ...task,
      updated: new Date().toISOString(),
    };
    if (existing) Object.assign(existing, stored);
    else list?.tasks.push(stored);
    return stored;
  }

  /** As if deleted in Google: kept, marked deleted. */
  remove(listId: string, taskId: string): void {
    this.put(listId, { id: taskId, deleted: true });
  }

  tasksOf(listId: string): StoredTask[] {
    return this.list(listId)?.tasks ?? [];
  }

  task(listId: string, taskId: string): StoredTask | undefined {
    return this.list(listId)?.tasks.find(({ id }) => id === taskId);
  }

  private list(listId: string): StoredList | undefined {
    return listId === "@default"
      ? this.lists[0]
      : this.lists.find(({ id }) => id === listId);
  }

  private answer(request: HttpRequest): HttpResponse {
    const url = new URL(request.url);
    const method = request.method ?? "GET";
    const path = url.pathname
      .replace("/tasks/v1/", "")
      .split("/")
      .map(decodeURIComponent);
    const query = url.searchParams;
    // Google clears fields sent as `null`.
    const body = Object.fromEntries(
      Object.entries(
        (request.body && "json" in request.body ? request.body.json : {}) ?? {},
      ).map(([key, value]) => [key, value ?? undefined]),
    ) as Partial<StoredTask>;

    if (path[0] === "users") {
      if (path.length === 3) {
        return ok({
          items: this.lists.map(({ id, title }) => ({ id, title })),
        });
      }
      const list = this.list(path[3] ?? "");
      return list ? ok({ id: list.id, title: list.title }) : NOT_FOUND;
    }

    const list = this.list(path[1] ?? "");
    if (!list) return NOT_FOUND;
    const taskId = path[3];
    if (taskId === undefined) {
      if (method === "POST") {
        const parent = query.get("parent") ?? undefined;
        return ok(
          this.put(list.id, { ...body, id: `t${this.nextId++}`, parent }),
        );
      }
      const updatedMin = query.get("updatedMin");
      const items = list.tasks.filter(
        (task) =>
          (!updatedMin || task.updated >= updatedMin) &&
          (!task.deleted || query.get("showDeleted") === "true"),
      );
      return ok({ items });
    }

    const task = list.tasks.find(({ id }) => id === taskId);
    if (!task || (task.deleted && method !== "GET")) return NOT_FOUND;
    if (method === "GET") return ok(task);
    if (method === "PATCH")
      return ok(this.put(list.id, { ...body, id: taskId }));
    if (method === "DELETE") {
      this.remove(list.id, taskId);
      return { status: 204, json: undefined };
    }
    // POST …/move
    const destination = this.list(query.get("destinationTasklist") ?? list.id);
    if (!destination) return NOT_FOUND;
    list.tasks.splice(list.tasks.indexOf(task), 1);
    return ok(
      this.put(destination.id, {
        ...task,
        parent: query.get("parent") ?? undefined,
      }),
    );
  }
}

export interface StoredTask {
  id: string;
  title: string;
  notes?: string | undefined;
  status: "needsAction" | "completed";
  due?: string | undefined;
  parent?: string | undefined;
  updated: string;
  deleted: boolean;
}

interface StoredList {
  id: string;
  title: string;
  tasks: StoredTask[];
}

function ok(json: unknown): HttpResponse {
  return { status: 200, json };
}

const NOT_FOUND: HttpResponse = {
  status: 404,
  json: { error: { message: "Not found" } },
};
