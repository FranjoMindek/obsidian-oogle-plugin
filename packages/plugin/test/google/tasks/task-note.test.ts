import { describe, expect, it } from "vitest";
import type { GoogleTask } from "../../../src/google/tasks/google-tasks-client.ts";
import {
  googleTaskPatch,
  isSyncedWithGoogle,
  newTaskNoteBasename,
  newTaskNoteProperties,
  parentsFirst,
  presentProperties,
  resolveConflict,
  taskNoteBasename,
  taskNoteFrontmatter,
  syncedValuesFromGoogleTask,
  parseSyncedValuesFromNote,
  syncedValuesHash,
  type TaskNoteSyncedValues,
  wikilinkPath,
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
      description: "2% only",
      completed: false,
      due: "2026-12-01",
      "google-account": "ada@example.com",
      "google-task-list": "Groceries",
      "google-url": "https://tasks.google.com/task/t1",
      "google-task-id": "t1",
      "google-task-list-id": "l1",
      "google-updated": "2026-11-29T10:00:00.000Z",
      "google-synced-hash": syncedValuesHash({
        title: "Buy milk",
        description: "2% only",
        completed: false,
        due: "2026-12-01",
        taskListTitle: "Groceries",
        parent: "",
      }),
      "oogle-push-to-google": true,
    });
  });

  it("keeps empty editable fields and marks absent ones", () => {
    const frontmatter = taskNoteFrontmatter({
      task: { ...TASK, due: undefined },
      taskList: TASK_LIST,
      accountEmail: "ada@example.com",
    });
    expect(frontmatter).toHaveProperty("due", null);
    expect(
      taskNoteFrontmatter({
        task: { ...TASK, notes: undefined },
        taskList: TASK_LIST,
        accountEmail: "ada@example.com",
      }),
    ).toHaveProperty("description", "");
    expect(frontmatter).toHaveProperty("completed-at", undefined);
    expect(frontmatter).toHaveProperty("deleted", undefined);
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

describe("synced values", () => {
  it("hash the same for a pulled task and its untouched note", () => {
    const pulled = syncedValuesFromGoogleTask({
      task: TASK,
      taskListTitle: "Groceries",
      parentWikilink: "[[t0]]",
    });
    const fromNote = parseSyncedValuesFromNote({
      title: "Buy milk",
      description: "2% only",
      completed: false,
      due: "2026-12-01",
      "google-task-list": "Groceries",
      parent: "[[t0]]",
    });
    expect(fromNote).toEqual(pulled);
    expect(syncedValuesHash(fromNote)).toBe(syncedValuesHash(pulled));
  });

  it("hash differently when any synced value changes", () => {
    const values: TaskNoteSyncedValues = {
      title: "Buy milk",
      description: "",
      completed: false,
      taskListTitle: "Groceries",
      parent: "",
    };
    const variants: TaskNoteSyncedValues[] = [
      values,
      { ...values, title: "Buy oat milk" },
      { ...values, description: "2%" },
      { ...values, completed: true },
      { ...values, due: "2026-12-01" },
      { ...values, taskListTitle: "Errands" },
      { ...values, parent: "[[t0]]" },
    ];
    expect(new Set(variants.map(syncedValuesHash)).size).toBe(variants.length);
  });

  it("read a due datetime as its date and ignore invalid ones", () => {
    const read = (due: unknown) => parseSyncedValuesFromNote({ due }).due;
    expect(read("2026-12-01T10:00")).toBe("2026-12-01");
    expect(read("tomorrow")).toBeUndefined();
    expect(read(20261201)).toBeUndefined();
  });
});

describe("resolveConflict", () => {
  const synced = taskNoteFrontmatter({
    task: { ...TASK, updated: "2026-12-01T10:00:00.000Z" },
    taskList: { id: "l1", title: "Groceries" },
    accountEmail: "ada@example.com",
    parentWikilink: "[[t0]]",
  });
  const edited = { ...synced, title: "Buy oat milk" };
  const resolve = (
    frontmatter: Record<string, unknown>,
    googleUpdated: string,
    noteModifiedAt = Date.parse("2026-12-01T11:00:00.000Z"),
  ) => resolveConflict({ frontmatter, noteModifiedAt, googleUpdated });

  it("does nothing when neither side changed", () => {
    expect(resolve(synced, "2026-12-01T10:00:00.000Z")).toEqual({
      winner: "none",
      conflict: false,
    });
  });

  it("takes the side that changed", () => {
    expect(resolve(edited, "2026-12-01T10:00:00.000Z")).toEqual({
      winner: "obsidian",
      conflict: false,
    });
    expect(resolve(synced, "2026-12-01T12:00:00.000Z")).toEqual({
      winner: "google",
      conflict: false,
    });
  });

  it("takes the newer change when both changed, Obsidian on a tie", () => {
    expect(resolve(edited, "2026-12-01T12:00:00.000Z")).toEqual({
      winner: "google",
      conflict: true,
    });
    expect(resolve(edited, "2026-12-01T10:30:00.000Z")).toEqual({
      winner: "obsidian",
      conflict: true,
    });
    expect(resolve(edited, "2026-12-01T11:00:00.000Z")).toEqual({
      winner: "obsidian",
      conflict: true,
    });
  });
});

describe("googleTaskPatch", () => {
  it("sends the whole task and clears what is absent", () => {
    expect(
      googleTaskPatch({
        title: "Buy oat milk",
        description: "",
        completed: false,
        taskListTitle: "Groceries",
        parent: "",
      }),
    ).toEqual({
      title: "Buy oat milk",
      notes: "",
      status: "needsAction",
      due: null,
      completed: null,
    });
  });

  it("sends a completed task with its due date", () => {
    expect(
      googleTaskPatch({
        title: "Call: Ada",
        description: "",
        completed: true,
        due: "2026-12-01",
        taskListTitle: "Groceries",
        parent: "[[t0]]",
      }),
    ).toEqual({
      title: "Call: Ada",
      notes: "",
      status: "completed",
      due: "2026-12-01T00:00:00.000Z",
    });
  });
});

describe("wikilinkPath", () => {
  it.each([
    ["[[abc123]]", "abc123"],
    ["[[abc123|Weekly shop]]", "abc123"],
    ["[[Folder/abc123#Heading]]", "Folder/abc123"],
    ["abc123", undefined],
    ["[[ ]]", undefined],
  ])("reads %s as %s", (property, path) => {
    expect(wikilinkPath(property)).toBe(path);
  });
});

describe("new task notes", () => {
  it("are ready for the push to create them", () => {
    expect(
      newTaskNoteProperties({
        title: "Call: Ada",
        description: "",
        due: null,
        accountEmail: "ada@example.com",
        taskListTitle: "My Tasks",
      }),
    ).toEqual({
      title: "Call: Ada",
      description: "",
      completed: false,
      due: null,
      "google-account": "ada@example.com",
      "google-task-list": "My Tasks",
      "oogle-push-to-google": true,
    });
  });

  it("get a readable file name until synced", () => {
    expect(newTaskNoteBasename('Call [Ada]: "now"?')).toBe("Call Ada now");
    expect(newTaskNoteBasename(" / ")).toBe("New task");
  });
});

describe("isSyncedWithGoogle", () => {
  it("syncs only when oogle-push-to-google is true", () => {
    expect(isSyncedWithGoogle({ "oogle-push-to-google": true })).toBe(true);
    expect(isSyncedWithGoogle({})).toBe(false);
    expect(isSyncedWithGoogle({ "oogle-push-to-google": "true" })).toBe(false);
    expect(isSyncedWithGoogle({ "oogle-push-to-google": false })).toBe(false);
  });
});

describe("taskNoteBasename", () => {
  it("is the task id", () => {
    expect(taskNoteBasename("MTIzNDU2-_x")).toBe("MTIzNDU2-_x");
  });

  it("replaces characters a file name can't have", () => {
    expect(taskNoteBasename("a/b:c")).toBe("a_b_c");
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
