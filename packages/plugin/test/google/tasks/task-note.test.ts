import { describe, expect, it } from "vitest";
import type { GoogleTask } from "../../../src/google/tasks/google-tasks-client.ts";
import {
  isSyncedWithGoogle,
  parentsFirst,
  presentProperties,
  replaceNoteBody,
  taskNoteBasename,
  taskNoteFolder,
  taskNoteFrontmatter,
} from "../../../src/google/tasks/task-note.ts";

describe("taskNoteFrontmatter", () => {
  it("maps an open task with a due date", () => {
    expect(
      presentProperties(
        taskNoteFrontmatter({
          task: TASK,
          taskList: TASK_LIST,
          accountEmail: "ada@example.com",
        }),
      ),
    ).toEqual({
      title: "Buy milk",
      completed: false,
      due: "2026-12-01",
      "google-account": "ada@example.com",
      "google-task-list": "Groceries",
      "google-url": "https://tasks.google.com/task/t1",
      "google-task-id": "t1",
      "google-task-list-id": "l1",
      "google-updated": "2026-11-29T10:00:00.000Z",
      "oogle-push-to-google": true,
    });
  });

  it("marks absent properties so updates can remove them", () => {
    const frontmatter = taskNoteFrontmatter({
      task: { ...TASK, due: undefined },
      taskList: TASK_LIST,
      accountEmail: "ada@example.com",
    });
    expect(frontmatter).toHaveProperty("due", undefined);
    expect(frontmatter).toHaveProperty("completed-at", undefined);
  });

  it("maps a completed subtask with links", () => {
    const frontmatter = taskNoteFrontmatter({
      task: {
        ...TASK,
        status: "completed",
        completedAt: "2026-11-29T10:00:00.000Z",
        parent: "t0",
        links: [{ type: "email", description: "", link: "https://mail/1" }],
      },
      taskList: TASK_LIST,
      accountEmail: "ada@example.com",
      parentWikilink: "[[Weekly shop]]",
    });
    expect(frontmatter).toMatchObject({
      completed: true,
      parent: "[[Weekly shop]]",
      "google-links": ["https://mail/1"],
    });
    expect(frontmatter["completed-at"]).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
    );
  });
});

describe("isSyncedWithGoogle", () => {
  it("stops only when oogle-push-to-google is false", () => {
    expect(isSyncedWithGoogle({ "oogle-push-to-google": true })).toBe(true);
    expect(isSyncedWithGoogle({})).toBe(true);
    expect(isSyncedWithGoogle({ "oogle-push-to-google": false })).toBe(false);
  });
});

describe("replaceNoteBody", () => {
  it("keeps the frontmatter", () => {
    expect(replaceNoteBody("---\na: 1\n---\nold", "new")).toBe(
      "---\na: 1\n---\nnew",
    );
  });

  it("handles empty frontmatter and notes without any", () => {
    expect(replaceNoteBody("---\n---\nold", "new")).toBe("---\n---\nnew");
    expect(replaceNoteBody("old", "new")).toBe("new");
  });
});

describe("taskNoteBasename", () => {
  it("removes characters Obsidian rejects", () => {
    expect(taskNoteBasename('Call [Ada] #work: "now"?')).toBe(
      "Call Ada work now",
    );
  });

  it("names untitled tasks", () => {
    expect(taskNoteBasename(" / ")).toBe("Untitled task");
  });
});

describe("taskNoteFolder", () => {
  it.each([
    ["none", "Google Tasks"],
    ["list", "Google Tasks/Groceries"],
    ["account-and-list", "Google Tasks/ada@example.com/Groceries"],
  ] as const)("builds %s subfolders", (subfolders, folder) => {
    expect(
      taskNoteFolder({
        notesFolder: "Google Tasks",
        subfolders,
        accountEmail: "ada@example.com",
        taskListTitle: "Groceries",
      }),
    ).toBe(folder);
  });

  it("allows the vault root", () => {
    expect(
      taskNoteFolder({
        notesFolder: "",
        subfolders: "list",
        accountEmail: "ada@example.com",
        taskListTitle: "Home/Work",
      }),
    ).toBe("Home Work");
  });
});

describe("parentsFirst", () => {
  it("puts subtasks after top level tasks", () => {
    const child = { ...TASK, id: "c", parent: "p" };
    const parent = { ...TASK, id: "p" };
    expect(parentsFirst([child, parent]).map(({ id }) => id)).toEqual([
      "p",
      "c",
    ]);
  });
});

const TASK: GoogleTask = {
  id: "t1",
  title: "Buy milk",
  notes: "2% only",
  status: "needsAction",
  due: "2026-12-01T00:00:00.000Z",
  updated: "2026-11-29T10:00:00.000Z",
  deleted: false,
  links: [],
  webViewLink: "https://tasks.google.com/task/t1",
};
const TASK_LIST = { id: "l1", title: "Groceries" };
