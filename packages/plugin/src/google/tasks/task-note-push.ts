import { Notice } from "obsidian";
import type { AuthorizedGoogleAccount } from "../accounts/google-account-manager.ts";
import { GoogleApiError } from "../google-api.ts";
import {
  DEFAULT_TASK_LIST_ID,
  type GoogleTask,
  type GoogleTaskList,
  GoogleTasksClient,
} from "./google-tasks-client.ts";
import type { GoogleTasksSettings } from "./google-tasks-settings.ts";
import {
  googleTaskPatch,
  hasUnpushedEdits,
  isSyncedWithGoogle,
  notePathBasename,
  parseSyncedValuesFromNote,
  parseTaskNote,
  resolveConflict,
  TASK_NOTE_PROPERTY,
  type TaskNoteSyncedValues,
  taskNoteTitle,
} from "./task-note.ts";
import type { TaskNoteStore } from "./task-note-store.ts";
import type { TaskNoteRecord } from "./task-note-sync.ts";

/**
 * Sends a task note to Google: creates the task for a new note, or moves
 * and patches the task when the note changed since the last sync. A newer
 * Google change wins; the next pull applies it.
 */
export async function pushNote({
  path,
  store,
  settings,
  resolveAccount,
}: {
  path: string;
  store: TaskNoteStore;
  settings: GoogleTasksSettings;
  resolveAccount: (
    accountEmail: string | undefined,
  ) => AuthorizedGoogleAccount | undefined;
}): Promise<void> {
  const note = store.noteAt(path);
  if (!note || !isSyncedWithGoogle(note.frontmatter)) return;
  const push = { note, store, settings, resolveAccount };
  const taskId = parseTaskNote(note.frontmatter).googleTaskId;
  if (taskId) {
    store.forgetCreatedTask(path);
    await updateTask(push, taskId);
  } else if (!store.hasCreatedTask(path)) {
    await createTask(push);
  }
}

interface Push {
  note: TaskNoteRecord;
  store: TaskNoteStore;
  settings: GoogleTasksSettings;
  resolveAccount: (
    accountEmail: string | undefined,
  ) => AuthorizedGoogleAccount | undefined;
}

async function createTask(push: Push): Promise<void> {
  const { note, store, settings } = push;
  const account = push.resolveAccount(
    parseTaskNote(note.frontmatter).accountEmail,
  );
  if (!account) {
    new Notice(
      `Can't send ${taskNoteTitle(note)} to Google Tasks: set google-account to an account with Tasks access, or pick a default account in Oogle settings.`,
    );
    return;
  }
  const client = new GoogleTasksClient(account);
  const noteValues = parseSyncedValuesFromNote(note.frontmatter);
  // A note without a title property is titled by its file name.
  const values = {
    ...noteValues,
    title: noteValues.title || notePathBasename(note.path),
  };
  const taskList = await findTaskList({
    client,
    taskListTitle: values.taskListTitle || settings.tasksDefaultTaskListTitle,
    note,
  });
  if (!taskList) return;
  const parentTaskId = parentTaskIdForNote({
    push,
    values,
    taskListId: taskList.id,
  });

  const task = await client.insertTask({
    taskListId: taskList.id,
    parentTaskId: parentTaskId ?? undefined,
    fields: googleTaskPatch(values),
  });
  store.rememberCreatedTask(note.path, task.id);

  await store.writeTaskProperties({
    path: note.path,
    task,
    taskList,
    accountEmail: account.email,
    parentWikilink: values.parent || undefined,
  });
  await store.renameToTaskId(note.path, task.id);
}

async function updateTask(push: Push, taskId: string): Promise<void> {
  const { note, store } = push;
  const taskNote = parseTaskNote(note.frontmatter);
  const taskListId = taskNote.googleTaskListId;
  if (!taskListId) return;

  if (!hasUnpushedEdits(note.frontmatter)) return;

  const account = push.resolveAccount(taskNote.accountEmail);
  if (!account) {
    new Notice(
      `Can't send ${taskNoteTitle(note)} to Google: connect ${String(note.frontmatter?.[TASK_NOTE_PROPERTY.googleAccount])} with Tasks access on this device.`,
    );
    return;
  }
  const client = new GoogleTasksClient(account);

  const remoteTask = await getTaskUnlessDeleted({ client, taskListId, taskId });
  if (!remoteTask) {
    await store.applyTaskDeletedInGoogle(note.path);
    return;
  }
  const { winner, conflict } = resolveConflict({
    frontmatter: note.frontmatter,
    noteModifiedAt: note.mtime,
    googleUpdated: remoteTask.updated,
  });
  if (winner !== "obsidian") return;

  const values = parseSyncedValuesFromNote(note.frontmatter);
  // An emptied or unknown list keeps the task where it is.
  const taskList =
    values.taskListTitle.trim() === ""
      ? await client.getTaskList(taskListId)
      : ((await findTaskList({
          client,
          taskListTitle: values.taskListTitle,
          note,
        })) ?? { id: taskListId, title: values.taskListTitle });
  const parentTaskId = parentTaskIdForNote({
    push,
    values,
    taskListId: taskList.id,
  });
  if (taskList.id !== taskListId) {
    await client.moveTask({
      taskListId,
      taskId,
      parentTaskId: parentTaskId ?? undefined,
      destinationTaskListId: taskList.id,
    });
  } else if (parentTaskId !== null && parentTaskId !== remoteTask.parent) {
    await client.moveTask({ taskListId, taskId, parentTaskId });
  }

  const pushedTask = await client.patchTask({
    taskListId: taskList.id,
    taskId,
    patch: googleTaskPatch(values),
  });
  if (conflict) {
    new Notice(
      `${taskNoteTitle(note)} changed in Google and in Obsidian. Kept the Obsidian version.`,
    );
  }
  await store.writeTaskProperties({
    path: note.path,
    task: pushedTask,
    taskList,
    accountEmail: account.email,
    parentWikilink: values.parent || undefined,
  });
}

/** `undefined` when Google no longer has the task. */
async function getTaskUnlessDeleted({
  client,
  taskListId,
  taskId,
}: {
  client: GoogleTasksClient;
  taskListId: string;
  taskId: string;
}): Promise<GoogleTask | undefined> {
  try {
    const task = await client.getTask({ taskListId, taskId });
    return task.deleted ? undefined : task;
  } catch (error) {
    if (error instanceof GoogleApiError && error.isGone) return undefined;
    throw error;
  }
}

/**
 * The list with this title, or Google's default list for an empty title.
 * Tells the user when no list has the title.
 */
async function findTaskList({
  client,
  taskListTitle,
  note,
}: {
  client: GoogleTasksClient;
  taskListTitle: string;
  note: TaskNoteRecord;
}): Promise<GoogleTaskList | undefined> {
  const title = taskListTitle.trim();
  if (title === "") return client.getTaskList(DEFAULT_TASK_LIST_ID);
  const taskLists = await client.listTaskLists();
  const taskList =
    taskLists.find((list) => list.title === title) ??
    taskLists.find((list) => list.title.toLowerCase() === title.toLowerCase());
  if (!taskList) {
    new Notice(
      `${notePathBasename(note.path)}: there's no Google task list named ${title}.`,
    );
  }
  return taskList;
}

/**
 * The task id of the note `parent` links to, `undefined` for no parent, or
 * `null` when the link isn't a synced task in the same list; then the task
 * keeps its current parent.
 */
function parentTaskIdForNote({
  push: { note, store },
  values,
  taskListId,
}: {
  push: Push;
  values: TaskNoteSyncedValues;
  taskListId: string;
}): string | undefined | null {
  if (values.parent.trim() === "") return undefined;
  const parent = parseTaskNote(
    store.linkedNote(values.parent, note.path)?.frontmatter,
  );
  if (parent.googleTaskId && parent.googleTaskListId === taskListId) {
    return parent.googleTaskId;
  }
  new Notice(
    `${notePathBasename(note.path)}: parent has to link to a synced task in the same list.`,
  );
  return null;
}
