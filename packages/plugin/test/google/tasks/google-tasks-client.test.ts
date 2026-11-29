import { describe, expect, it, vi } from "vitest";
import {
  GoogleTasksApiError,
  GoogleTasksClient,
} from "../../../src/google/tasks/google-tasks-client.ts";
import { getJsonWithAccessToken } from "../../../src/obsidian/json-request.ts";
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

  it("turns error answers into GoogleTasksApiError", async () => {
    answerGetsWith({
      status: 403,
      json: { error: { message: "Insufficient permission" } },
    });

    const error = await client()
      .listTaskLists()
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(GoogleTasksApiError);
    expect(error).toMatchObject({ status: 403 });
    expect((error as Error).message).toContain("Insufficient permission");
  });
});

function client(): GoogleTasksClient {
  return new GoogleTasksClient({
    getValidAccessToken: () => Promise.resolve("a1"),
  });
}

function answerGetsWith(
  ...responses: JsonHttpResponse[]
): { url: string; accessToken: string }[] {
  const requests: { url: string; accessToken: string }[] = [];
  vi.mocked(getJsonWithAccessToken).mockImplementation((request) => {
    requests.push(request);
    const response = responses.shift();
    if (!response) throw new Error(`Unexpected GET ${request.url}`);
    return Promise.resolve(response);
  });
  return requests;
}
