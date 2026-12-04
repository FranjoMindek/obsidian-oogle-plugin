import { describe, expect, it, vi } from "vitest";
import { GoogleApiError } from "../../../src/google/google-api.ts";
import { GoogleTasksClient } from "../../../src/google/tasks/google-tasks-client.ts";
import { requestJsonWithAccessToken } from "../../../src/obsidian/json-request.ts";
import type { JsonHttpResponse } from "../../../src/shared/types.ts";

vi.mock("../../../src/obsidian/json-request.ts");

describe("GoogleTasksClient", () => {
  it("follows pages and sends the access token", async () => {
    const requests = answerGetsWith(
      {
        status: 200,
        json: {
          items: [{ id: "l1", title: "Groceries" }],
          nextPageToken: "p2",
        },
      },
      { status: 200, json: { items: [{ id: "l2" }, { title: "no id" }] } },
    );

    const taskLists = await client().listTaskLists();

    expect(taskLists).toEqual([
      { id: "l1", title: "Groceries" },
      { id: "l2", title: "" },
    ]);
    expect(requests.map(({ accessToken }) => accessToken)).toEqual([
      "a1",
      "a1",
    ]);
    expect(new URL(requests[1]?.url ?? "").searchParams.get("pageToken")).toBe(
      "p2",
    );
  });

  it("asks for completed, hidden and, when incremental, deleted tasks", async () => {
    const requests = answerGetsWith({ status: 200, json: {} });

    await client().listTasks({
      taskListId: "l/1",
      updatedMin: "2026-11-29T10:00:00.000Z",
    });

    const url = new URL(requests[0]?.url ?? "");
    expect(url.pathname).toBe("/tasks/v1/lists/l%2F1/tasks");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      showCompleted: "true",
      showHidden: "true",
      showDeleted: "true",
      updatedMin: "2026-11-29T10:00:00.000Z",
      maxResults: "100",
    });
  });

  it("parses tasks", async () => {
    answerGetsWith({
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
    const requests = answerGetsWith({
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
    expect(requests[0]).toMatchObject({
      url: "https://tasks.googleapis.com/tasks/v1/lists/l1/tasks/t1",
      method: "PATCH",
      jsonBody: patch,
    });
  });

  it("resolves the default list to its real id", async () => {
    const requests = answerGetsWith({
      status: 200,
      json: { id: "l1", title: "My Tasks" },
    });

    expect(await client().getTaskList("@default")).toEqual({
      id: "l1",
      title: "My Tasks",
    });
    expect(requests[0]?.url).toBe(
      "https://tasks.googleapis.com/tasks/v1/users/@me/lists/%40default",
    );
  });

  it("inserts a subtask", async () => {
    const requests = answerGetsWith({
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
    expect(requests[0]).toMatchObject({
      url: "https://tasks.googleapis.com/tasks/v1/lists/l1/tasks?parent=t1",
      method: "POST",
      jsonBody: fields,
    });
  });

  it("moves a task to another list at the top level", async () => {
    const requests = answerGetsWith({
      status: 200,
      json: { id: "t1", updated: "2026-11-30T00:00:00.000Z" },
    });

    await client().moveTask({
      taskListId: "l1",
      taskId: "t1",
      destinationTaskListId: "l2",
    });

    expect(requests[0]).toMatchObject({
      url: "https://tasks.googleapis.com/tasks/v1/lists/l1/tasks/t1/move?destinationTasklist=l2",
      method: "POST",
    });
  });

  it("treats deleting a task that is already gone as done", async () => {
    answerGetsWith({ status: 404, json: { error: { message: "Not Found" } } });
    await expect(
      client().deleteTask({ taskListId: "l1", taskId: "t1" }),
    ).resolves.toBeUndefined();
  });

  it("reports other delete failures", async () => {
    answerGetsWith({ status: 500, json: undefined });
    await expect(
      client().deleteTask({ taskListId: "l1", taskId: "t1" }),
    ).rejects.toThrow("500");
  });

  it("turns error answers into GoogleApiError", async () => {
    answerGetsWith({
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
    getValidAccessToken: () => Promise.resolve("a1"),
  });
}

interface RecordedRequest {
  url: string;
  accessToken: string;
  method?: string | undefined;
  jsonBody?: unknown;
}

function answerGetsWith(...responses: JsonHttpResponse[]): RecordedRequest[] {
  const requests: RecordedRequest[] = [];
  vi.mocked(requestJsonWithAccessToken).mockImplementation((request) => {
    requests.push(request);
    const response = responses.shift();
    if (!response) throw new Error(`Unexpected GET ${request.url}`);
    return Promise.resolve(response);
  });
  return requests;
}
