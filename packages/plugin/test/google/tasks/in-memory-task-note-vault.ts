import type {
  TaskNoteRecord,
  TaskNoteVault,
} from "../../../src/google/tasks/task-note-sync.ts";

/**
 * Notes in memory, by path. Writes stamp `mtime` with `Date.now()`. Trashing
 * a note calls `onDeleted`, like Obsidian's `deleted` event does.
 */
export class InMemoryTaskNoteVault implements TaskNoteVault {
  readonly folders = new Set<string>();
  readonly trashedPaths: string[] = [];
  onDeleted: (
    path: string,
    previousFrontmatter: Record<string, unknown> | undefined,
  ) => Promise<void> = () => Promise.resolve();

  private readonly notesByPath = new Map<string, TaskNoteRecord>();

  /** A note as the user wrote it. */
  put(path: string, frontmatter: Record<string, unknown>): void {
    const existing = this.notesByPath.get(path);
    this.notesByPath.set(path, {
      path,
      ctime: existing?.ctime ?? Date.now(),
      mtime: Date.now(),
      frontmatter: structuredClone(frontmatter),
    });
  }

  /** Changes some properties, as the user would. */
  edit(path: string, properties: Record<string, unknown>): void {
    this.put(path, { ...this.noteAt(path)?.frontmatter, ...properties });
  }

  frontmatterOf(path: string): Record<string, unknown> | undefined {
    return this.noteAt(path)?.frontmatter;
  }

  paths(): string[] {
    return [...this.notesByPath.keys()].sort();
  }

  get notes(): TaskNoteRecord[] {
    return [...this.notesByPath.values()].filter(({ path }) =>
      path.endsWith(".md"),
    );
  }

  noteAt(path: string): TaskNoteRecord | undefined {
    return this.notesByPath.get(path);
  }

  createNote(
    path: string,
    frontmatter: Record<string, unknown>,
  ): Promise<void> {
    if (this.notesByPath.has(path)) throw new Error(`${path} exists.`);
    const folder = path.includes("/")
      ? path.slice(0, path.lastIndexOf("/"))
      : "";
    if (folder && !this.folders.has(folder)) {
      throw new Error(`There's no folder ${folder}.`);
    }
    this.put(path, frontmatter);
    return Promise.resolve();
  }

  processFrontmatter(
    path: string,
    update: (frontmatter: Record<string, unknown>) => void,
  ): Promise<void> {
    const frontmatter = structuredClone(this.existing(path).frontmatter ?? {});
    update(frontmatter);
    this.put(path, frontmatter);
    return Promise.resolve();
  }

  renameNote(path: string, newPath: string): Promise<void> {
    const note = this.existing(path);
    if (this.notesByPath.has(newPath)) throw new Error(`${newPath} exists.`);
    this.notesByPath.delete(path);
    this.notesByPath.set(newPath, { ...note, path: newPath });
    return Promise.resolve();
  }

  /** Also what the user deleting a note does. */
  async trashNote(path: string): Promise<void> {
    const note = this.existing(path);
    this.notesByPath.delete(path);
    this.trashedPaths.push(path);
    await this.onDeleted(path, note.frontmatter);
  }

  ensureFolder(folder: string): Promise<void> {
    let path = "";
    for (const segment of folder.split("/")) {
      path = path ? `${path}/${segment}` : segment;
      this.folders.add(path);
    }
    return Promise.resolve();
  }

  /** Shortest form: the file name, as Obsidian does for unique names. */
  linkText(path: string): string {
    return basename(this.existing(path).path);
  }

  resolveLink(linkPath: string): string | undefined {
    return [...this.notesByPath.keys()].find(
      (path) => path === `${linkPath}.md` || basename(path) === linkPath,
    );
  }

  private existing(path: string): TaskNoteRecord {
    const note = this.notesByPath.get(path);
    if (!note) throw new Error(`There's no note ${path}.`);
    return note;
  }
}

function basename(path: string): string {
  return (path.split("/").at(-1) ?? path).replace(/\.md$/, "");
}
