import { describe, expect, it } from "vitest";
import {
  isOverdue,
  openTasks,
  overdueTasks,
  type TaskItem,
  parseTaskItem,
  tasksByDueDay,
  tasksDueOn,
} from "../../../src/google/tasks/task-items.ts";

describe("parseTaskItem", () => {
  it("reads a synced task note", () => {
    expect(
      parseTaskItem({
        notePath: "Google Tasks/t1.md",
        frontmatter: {
          title: "Buy milk",
          description: "",
          completed: false,
          due: "2026-12-01",
          "google-account": "ada@example.com",
          "google-task-list": "Groceries",
          "google-task-list-id": "l1",
          "google-task-id": "t1",
        },
      }),
    ).toEqual({
      notePath: "Google Tasks/t1.md",
      title: "Buy milk",
      description: "",
      completed: false,
      due: "2026-12-01",
      accountEmail: "ada@example.com",
      taskListId: "l1",
      taskListTitle: "Groceries",
      googleUrl: undefined,
      pendingInGoogle: false,
    });
  });

  it("skips other notes and tasks deleted in Google", () => {
    const read = (frontmatter: Record<string, unknown>) =>
      parseTaskItem({ notePath: "x.md", frontmatter });
    expect(read({ title: "Not a task" })).toBeUndefined();
    expect(read({ "google-task-id": "t1", deleted: true })).toBeUndefined();
  });

  it("includes notes waiting to become Google tasks", () => {
    expect(
      parseTaskItem({
        notePath: "New task.md",
        frontmatter: { title: "Call Ada", "oogle-push-to-google": true },
      }),
    ).toMatchObject({
      title: "Call Ada",
      pendingInGoogle: true,
      taskListId: "",
    });
  });
});

describe("task lists for views", () => {
  const tasks = [
    task({ title: "B", due: "2026-12-01" }),
    task({ title: "A", due: "2026-12-01", completed: true }),
    task({ title: "C" }),
    task({ title: "D", due: "2026-11-30" }),
  ];

  it("lists a day's tasks with open ones first", () => {
    expect(tasksDueOn(tasks, "2026-12-01").map(({ title }) => title)).toEqual([
      "B",
      "A",
    ]);
  });

  it("lists open tasks by due date, undated last", () => {
    expect(openTasks(tasks).map(({ title }) => title)).toEqual(["D", "B", "C"]);
  });

  it("lists open tasks due before today as late", () => {
    const late = [
      ...tasks,
      task({ title: "E", due: "2026-11-29", completed: true }),
    ];
    expect(overdueTasks(late, "2026-12-01").map(({ title }) => title)).toEqual([
      "D",
    ]);
    expect(isOverdue(task({ due: "2026-12-01" }), "2026-12-01")).toBe(false);
    expect(isOverdue(task({}), "2026-12-01")).toBe(false);
  });

  it("groups dated tasks by day", () => {
    const byDay = tasksByDueDay(tasks);
    expect([...byDay.keys()].sort()).toEqual(["2026-11-30", "2026-12-01"]);
    expect(byDay.get("2026-12-01")?.map(({ title }) => title)).toEqual([
      "B",
      "A",
    ]);
  });
});

function task(overrides: Partial<TaskItem>): TaskItem {
  return {
    notePath: `${overrides.title ?? "x"}.md`,
    title: "",
    description: "",
    completed: false,
    accountEmail: "ada@example.com",
    taskListId: "l1",
    taskListTitle: "Groceries",
    pendingInGoogle: false,
    ...overrides,
  };
}
