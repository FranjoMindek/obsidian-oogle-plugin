import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthorizedGoogleAccount } from "../../../src/google/accounts/google-account-manager.ts";
import {
  DEFAULT_GOOGLE_TASKS_SETTINGS,
  type GoogleTasksSettings,
} from "../../../src/google/tasks/google-tasks-settings.ts";
import { TaskNoteSync } from "../../../src/google/tasks/task-note-sync.ts";
import { shownNotices } from "../../obsidian-mock.ts";
import { FakeHttpClient } from "../fake-http-client.ts";
import { InMemoryGoogleTasks } from "./in-memory-google-tasks.ts";
import { InMemoryTaskNoteVault } from "./in-memory-task-note-vault.ts";

/**
 * Task note sync against notes and Google Tasks in memory, driven the way
 * Obsidian's events and the calendar drive it.
 */
describe("TaskNoteSync", () => {
  let vault: InMemoryTaskNoteVault;
  let google: InMemoryGoogleTasks;
  let adaHttp: FakeHttpClient;
  let accounts: AuthorizedGoogleAccount[];
  let settings: GoogleTasksSettings;
  let sync: TaskNoteSync;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(START);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    shownNotices.length = 0;
    vault = new InMemoryTaskNoteVault();
    google = new InMemoryGoogleTasks()
      .addList("l1", "My Tasks")
      .addList("l2", "Groceries");
    adaHttp = new FakeHttpClient().handle(google.handle);
    accounts = [{ id: "ada", email: "ada@example.com", http: adaHttp.http }];
    settings = {
      ...DEFAULT_GOOGLE_TASKS_SETTINGS,
      tasksSyncEnabled: true,
      tasksNotesFolder: "Tasks",
    };
    sync = createSync();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function createSync(): TaskNoteSync {
    const storage = new Map<string, unknown>();
    const created = new TaskNoteSync({
      vault,
      deviceStorage: {
        loadLocalStorage: (key: string) => storage.get(key) ?? null,
        saveLocalStorage: (key: string, value: unknown) => {
          storage.set(key, value);
        },
      },
      settings,
      accountsWithTasksAccess: () => accounts,
    });
    vault.onDeleted = (path, frontmatter) =>
      created.handleNoteDeleted(path, frontmatter);
    return created;
  }

  /** Pulls a task named "Buy milk" into `Tasks/t1.md`. */
  async function pullBuyMilk(): Promise<void> {
    google.put("l1", { id: "t1", title: "Buy milk" });
    later();
    await sync.syncNow();
    later();
  }

  function sentRequests(method: string): string[] {
    return adaHttp.requests
      .filter((request) => (request.method ?? "GET") === method)
      .map(({ url }) => new URL(url).pathname);
  }

  describe("pulling", () => {
    it("creates a note per task, subtasks linking to their parent", async () => {
      google.put("l1", { id: "c1", title: "Book hotel", parent: "p1" });
      google.put("l1", { id: "p1", title: "Plan trip" });

      await sync.syncNow();

      expect(vault.paths()).toEqual(["Tasks/c1.md", "Tasks/p1.md"]);
      expect(vault.frontmatterOf("Tasks/c1.md")).toMatchObject({
        title: "Book hotel",
        parent: "[[p1]]",
        "google-account": "ada@example.com",
        "google-task-list": "My Tasks",
        "google-task-id": "c1",
        "oogle-push-to-google": true,
      });
    });

    it("updates notes of tasks changed in Google, keeping other properties", async () => {
      await pullBuyMilk();
      vault.edit("Tasks/t1.md", { tags: ["home"] });
      later();
      google.put("l1", { id: "t1", title: "Buy oat milk" });

      await sync.syncNow();

      expect(vault.frontmatterOf("Tasks/t1.md")).toMatchObject({
        title: "Buy oat milk",
        tags: ["home"],
      });
      expect(shownNotices).toEqual([]);
    });

    it("asks only for tasks changed since the last pull", async () => {
      await pullBuyMilk();
      await sync.syncNow();

      const taskQueries = adaHttp.requests
        .map(({ url }) => new URL(url))
        .filter(({ pathname }) => pathname.endsWith("/l1/tasks"))
        .map(({ searchParams }) => searchParams.get("updatedMin"));
      expect(taskQueries).toEqual([
        null,
        new Date(START.getTime() + 60_000).toISOString(),
      ]);
    });

    it("pulls everything again after redownloading all tasks", async () => {
      await pullBuyMilk();
      await vault.trashNote("Tasks/t1.md");

      await sync.syncNow();
      expect(vault.paths()).toEqual([]);
      await sync.redownloadAllTasks();

      expect(vault.paths()).toEqual(["Tasks/t1.md"]);
      expect(shownNotices.at(-1)).toBe("Google Tasks synced.");
    });

    it("syncs on the timer once the interval passed", async () => {
      await pullBuyMilk();
      google.put("l1", { id: "t2", title: "Buy eggs" });

      sync.syncIfIntervalPassed();
      await settle();
      expect(vault.paths()).toEqual(["Tasks/t1.md"]);

      vi.setSystemTime(START.getTime() + 6 * 60_000);
      sync.syncIfIntervalPassed();
      await settle();
      expect(vault.paths()).toEqual(["Tasks/t1.md", "Tasks/t2.md"]);
    });

    it("does nothing while sync is off, and says so when asked", async () => {
      settings.tasksSyncEnabled = false;
      google.put("l1", { id: "t1", title: "Buy milk" });

      await sync.syncNow();
      await sync.syncNow({ manual: true });

      expect(vault.paths()).toEqual([]);
      expect(adaHttp.requests).toEqual([]);
      expect(shownNotices).toEqual([
        "Turn on Sync Google Tasks in Oogle settings first.",
      ]);
    });
  });

  describe("pushing", () => {
    it("sends note edits to Google once", async () => {
      await pullBuyMilk();
      vault.edit("Tasks/t1.md", { title: "Buy oat milk", completed: true });

      await sync.handleNoteChanged("Tasks/t1.md");
      const sentCount = adaHttp.requests.length;
      await sync.handleNoteChanged("Tasks/t1.md");

      expect(google.task("l1", "t1")).toMatchObject({
        title: "Buy oat milk",
        status: "completed",
      });
      expect(adaHttp.requests).toHaveLength(sentCount);
    });

    it("moves the task to the list its note names", async () => {
      await pullBuyMilk();
      vault.edit("Tasks/t1.md", { "google-task-list": "Groceries" });

      await sync.handleNoteChanged("Tasks/t1.md");

      expect(google.task("l2", "t1")?.title).toBe("Buy milk");
      expect(vault.frontmatterOf("Tasks/t1.md")).toMatchObject({
        "google-task-list-id": "l2",
      });
    });
  });

  describe("conflicts", () => {
    it("keep the Google version when it changed after the note", async () => {
      await pullBuyMilk();
      vault.edit("Tasks/t1.md", { title: "Obsidian title" });
      later();
      google.put("l1", { id: "t1", title: "Google title" });

      await sync.handleNoteChanged("Tasks/t1.md");
      await sync.syncNow();

      expect(google.task("l1", "t1")?.title).toBe("Google title");
      expect(vault.frontmatterOf("Tasks/t1.md")?.["title"]).toBe(
        "Google title",
      );
      expect(shownNotices).toEqual([
        "Obsidian title changed in Google and in Obsidian. Kept the Google version.",
      ]);
    });

    it("keep the Obsidian version when the note changed after Google", async () => {
      await pullBuyMilk();
      google.put("l1", { id: "t1", title: "Google title" });
      later();
      vault.edit("Tasks/t1.md", { title: "Obsidian title" });

      await sync.syncNow();
      await sync.handleNoteChanged("Tasks/t1.md");

      expect(google.task("l1", "t1")?.title).toBe("Obsidian title");
      expect(vault.frontmatterOf("Tasks/t1.md")?.["title"]).toBe(
        "Obsidian title",
      );
      expect(shownNotices).toEqual([
        "Obsidian title changed in Google and in Obsidian. Kept the Obsidian version.",
      ]);
    });
  });

  describe("deleting", () => {
    it("trashes newer duplicate notes of a task, keeping the task", async () => {
      settings.tasksWhenNoteDeleted = "delete-task";
      await pullBuyMilk();
      vault.put("Tasks/t1 2.md", vault.frontmatterOf("Tasks/t1.md") ?? {});

      await sync.syncNow();

      expect(vault.trashedPaths).toEqual(["Tasks/t1 2.md"]);
      expect(vault.paths()).toEqual(["Tasks/t1.md"]);
      expect(google.task("l1", "t1")?.deleted).toBe(false);
    });

    it("deletes the Google task of a deleted note when the user chose that", async () => {
      settings.tasksWhenNoteDeleted = "delete-task";
      await pullBuyMilk();

      await vault.trashNote("Tasks/t1.md");

      expect(google.task("l1", "t1")?.deleted).toBe(true);
      expect(shownNotices).toEqual(["Deleted Buy milk in Google Tasks."]);
    });

    it("keeps the Google task of a deleted note by default", async () => {
      await pullBuyMilk();

      await vault.trashNote("Tasks/t1.md");

      expect(google.task("l1", "t1")?.deleted).toBe(false);
      expect(sentRequests("DELETE")).toEqual([]);
    });

    it("keeps the note of a task deleted in Google, marked and no longer synced", async () => {
      await pullBuyMilk();
      google.remove("l1", "t1");

      await sync.syncNow();
      vault.edit("Tasks/t1.md", { title: "Buy oat milk" });
      await sync.handleNoteChanged("Tasks/t1.md");

      expect(vault.frontmatterOf("Tasks/t1.md")).toMatchObject({
        deleted: true,
        "oogle-push-to-google": false,
      });
      expect(sentRequests("PATCH")).toEqual([]);
    });

    it("trashes the note of a task deleted in Google without deleting again", async () => {
      settings.tasksWhenDeletedInGoogle = "trash-note";
      settings.tasksWhenNoteDeleted = "delete-task";
      await pullBuyMilk();
      google.remove("l1", "t1");

      await sync.syncNow();

      expect(vault.trashedPaths).toEqual(["Tasks/t1.md"]);
      expect(sentRequests("DELETE")).toEqual([]);
      expect(shownNotices).toEqual([]);
    });
  });

  describe("from the calendar", () => {
    it("creates a note whose push creates the task and names the note after it", async () => {
      const path = await sync.createTask(CALL_ADA);
      expect(path).toBe("Tasks/Call Ada.md");

      await sync.handleNoteChanged(path);

      const [task] = google.tasksOf("l2");
      expect(task).toMatchObject({
        title: "Call Ada",
        due: "2026-12-03T00:00:00.000Z",
      });
      expect(vault.paths()).toEqual([`Tasks/${task?.id}.md`]);
      expect(vault.frontmatterOf(`Tasks/${task?.id}.md`)).toMatchObject({
        "google-task-id": task?.id,
        "google-task-list-id": "l2",
      });
    });

    it("doesn't create the task twice while the renamed note's metadata lags", async () => {
      const path = await sync.createTask(CALL_ADA);
      const newNoteFrontmatter = vault.frontmatterOf(path) ?? {};
      await sync.handleNoteChanged(path);
      const renamedPath = vault.paths()[0] ?? "";

      vault.put(renamedPath, newNoteFrontmatter);
      await sync.handleNoteChanged(renamedPath);

      expect(google.tasksOf("l2")).toHaveLength(1);
    });

    it("deletes a task in Google and trashes its note, matching the account in any case", async () => {
      settings.tasksWhenNoteDeleted = "delete-task";
      await pullBuyMilk();
      vault.edit("Tasks/t1.md", { "google-account": "ADA@Example.com" });

      await sync.deleteTask("Tasks/t1.md");

      expect(google.task("l1", "t1")?.deleted).toBe(true);
      expect(vault.paths()).toEqual([]);
      expect(sentRequests("DELETE")).toHaveLength(1);
      expect(shownNotices).toEqual([]);
    });

    it("only trashes the note of a task not in Google yet", async () => {
      const path = await sync.createTask(CALL_ADA);

      await sync.deleteTask(path);

      expect(vault.paths()).toEqual([]);
      expect(adaHttp.requests).toEqual([]);
    });

    it("throws when deleting a task whose note doesn't exist", async () => {
      await expect(sync.deleteTask("Tasks/missing.md")).rejects.toThrow(
        "No task note at Tasks/missing.md",
      );
      expect(adaHttp.requests).toEqual([]);
    });
  });

  describe("accounts", () => {
    it("create new tasks in the default account, ignoring case", async () => {
      const bobGoogle = new InMemoryGoogleTasks().addList("b1", "Bob's");
      accounts.push({
        id: "bob",
        email: "bob@example.com",
        http: new FakeHttpClient().handle(bobGoogle.handle).http,
      });
      settings.tasksDefaultAccountEmail = "Bob@Example.com";
      await vault.ensureFolder("Tasks");
      vault.put("Tasks/Call.md", { "oogle-push-to-google": true });

      await sync.handleNoteChanged("Tasks/Call.md");

      expect(bobGoogle.tasksOf("b1")).toMatchObject([{ title: "Call" }]);
      expect(google.tasksOf("l1")).toEqual([]);
    });

    it("tell the user when no account fits a new note", async () => {
      accounts.push({
        id: "bob",
        email: "bob@example.com",
        http: adaHttp.http,
      });
      await vault.ensureFolder("Tasks");
      vault.put("Tasks/Call.md", { "oogle-push-to-google": true });

      await sync.handleNoteChanged("Tasks/Call.md");

      expect(adaHttp.requests).toEqual([]);
      expect(shownNotices).toEqual([
        "Can't send Call to Google Tasks: set google-account to an account with Tasks access, or pick a default account in Oogle settings.",
      ]);
    });
  });
});

const START = new Date("2026-12-01T10:00:00.000Z");

/** Lets a minute pass, so the next change is newer. */
function later(): void {
  vi.setSystemTime(Date.now() + 60_000);
}

/** Lets background work like a timer's sync finish; it never waits on timers. */
function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

const CALL_ADA = {
  title: "Call Ada",
  description: "",
  due: "2026-12-03",
  accountEmail: "ada@example.com",
  taskListTitle: "Groceries",
};
