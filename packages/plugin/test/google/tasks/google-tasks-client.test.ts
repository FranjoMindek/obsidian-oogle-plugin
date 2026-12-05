import { beforeEach, describe, expect, it } from "vitest";
import {
  GoogleApiError,
  withAccessToken,
} from "../../../src/google/google-api.ts";
import { GoogleTasksClient } from "../../../src/google/tasks/google-tasks-client.ts";
import { FakeHttpClient } from "../fake-http-client.ts";

let google: FakeHttpClient;

beforeEach(() => {
  google = new FakeHttpClient();
});

describe("GoogleTasksClient", () => {
  it("follows pages and sends the access token", async () => {
    google
      .get(LISTS_URL, {
        status: 200,
        json: {
          items: [{ id: "l1", title: "Groceries" }],
          nextPageToken: "p2",
        },
      })
      .get(`${LISTS_URL}?pageToken=p2`, {
        status: 200,
        json: { items: [{ id: "l2" }, { title: "no id" }] },
      });

    const taskLists = await client().listTaskLists();

    expect(taskLists).toEqual([
      { id: "l1", title: "Groceries" },
      { id: "l2", title: "" },
    ]);
    expect(google.requests.map(({ accessToken }) => accessToken)).toEqual([
      "a1",
      "a1",
    ]);
  });

  it("asks for completed, hidden and, when incremental, deleted tasks", async () => {
    google.get(`${API}/lists/l%2F1/tasks`, {
      status: 200,
      json: {},
    });

    await client().listTasks({
      taskListId: "l/1",
      updatedMin: "2026-11-29T10:00:00.000Z",
    });

    const url = new URL(google.requests[0]?.url ?? "");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      showCompleted: "true",
      showHidden: "true",
      showDeleted: "true",
      updatedMin: "2026-11-29T10:00:00.000Z",
      maxResults: "100",
    });
  });

  it("parses tasks", async () => {
    google.get(`${API}/lists/l1/tasks`, {
      status: 200,
      json: {
        items: [
          {
            id: "t1",
            title: "Buy milk",
            status: "completed",
            completed: "2026-11-29T10:00:00.000Z",
            updated: "2026-11-29T10:00:00.000Z",
            parent: "t0",
            links: [{ type: "email", link: "https://mail/1" }, { type: "x" }],
          },
          { id: "no-updated" },
        ],
      },
    });

    expect(await client().listTasks({ taskListId: "l1" })).toEqual([
      {
        id: "t1",
        title: "Buy milk",
        notes: undefined,
        status: "completed",
        due: undefined,
        completedAt: "2026-11-29T10:00:00.000Z",
        updated: "2026-11-29T10:00:00.000Z",
        parent: "t0",
        deleted: false,
        links: [{ type: "email", description: "", link: "https://mail/1" }],
        webViewLink: undefined,
      },
    ]);
  });

  it("patches a task and returns what Google stored", async () => {
    google.respond("PATCH", `${API}/lists/l1/tasks/t1`, {
      status: 200,
      json: {
        id: "t1",
        title: "Buy oat milk",
        updated: "2026-11-30T00:00:00.000Z",
      },
    });
    const patch = {
      title: "Buy oat milk",
      notes: "",
      status: "needsAction",
      due: null,
      completed: null,
    } as const;

    const task = await client().patchTask({
      taskListId: "l1",
      taskId: "t1",
      patch,
    });

    expect(task.updated).toBe("2026-11-30T00:00:00.000Z");
    expect(google.requests[0]?.body).toEqual({ json: patch });
  });

  it("resolves the default list to its real id", async () => {
    google.get(`${LISTS_URL}/%40default`, {
      status: 200,
      json: { id: "l1", title: "My Tasks" },
    });

    expect(await client().getTaskList("@default")).toEqual({
      id: "l1",
      title: "My Tasks",
    });
  });

  it("inserts a subtask", async () => {
    google.respond("POST", `${API}/lists/l1/tasks?parent=t1`, {
      status: 200,
      json: {
        id: "t2",
        title: "Buy milk",
        updated: "2026-11-30T00:00:00.000Z",
      },
    });
    const fields = {
      title: "Buy milk",
      notes: "",
      status: "needsAction",
      due: null,
    } as const;

    const task = await client().insertTask({
      taskListId: "l1",
      parentTaskId: "t1",
      fields,
    });

    expect(task.id).toBe("t2");
    expect(google.requests[0]?.body).toEqual({ json: fields });
  });

  it("moves a task to another list at the top level", async () => {
    google.respond(
      "POST",
      `${API}/lists/l1/tasks/t1/move?destinationTasklist=l2`,
      { status: 200, json: { id: "t1", updated: "2026-11-30T00:00:00.000Z" } },
    );

    const task = await client().moveTask({
      taskListId: "l1",
      taskId: "t1",
      destinationTaskListId: "l2",
    });

    expect(task.id).toBe("t1");
    expect(
      new URL(google.requests[0]?.url ?? "").searchParams.has("parent"),
    ).toBe(false);
  });

  it("treats deleting a task that is already gone as done", async () => {
    google.respond("DELETE", `${API}/lists/l1/tasks/t1`, {
      status: 404,
      json: { error: { message: "Not Found" } },
    });
    await expect(
      client().deleteTask({ taskListId: "l1", taskId: "t1" }),
    ).resolves.toBeUndefined();
  });

  it("reports other delete failures", async () => {
    google.respond("DELETE", `${API}/lists/l1/tasks/t1`, {
      status: 500,
      json: undefined,
    });
    await expect(
      client().deleteTask({ taskListId: "l1", taskId: "t1" }),
    ).rejects.toThrow("500");
  });

  it("turns error answers into GoogleApiError", async () => {
    google.get(LISTS_URL, {
      status: 403,
      json: { error: { message: "Insufficient permission" } },
    });

    const error = await client()
      .listTaskLists()
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(GoogleApiError);
    expect(error).toMatchObject({ status: 403 });
    expect((error as Error).message).toContain("Insufficient permission");
  });
});

function client(): GoogleTasksClient {
  return new GoogleTasksClient({
    http: withAccessToken(google.http, () => Promise.resolve("a1")),
  });
}

const API = "https://tasks.googleapis.com/tasks/v1";
const LISTS_URL = `${API}/users/@me/lists`;
