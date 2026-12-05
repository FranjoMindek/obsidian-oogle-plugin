import { type App, stringifyYaml, TFile, TFolder } from "obsidian";
import type {
  TaskNoteRecord,
  TaskNoteVault,
} from "../google/tasks/task-note-sync.ts";

/**
 * Task notes in the Obsidian vault. Frontmatter comes from the metadata
 * cache; writes go through the file manager, so they are atomic and keep
 * links up to date.
 */
export function obsidianTaskNoteVault(app: App): TaskNoteVault {
  const fileAt = (path: string): TFile => {
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error(`There's no note ${path}.`);
    return file;
  };
  const recordOf = (file: TFile): TaskNoteRecord => ({
    path: file.path,
    ctime: file.stat.ctime,
    mtime: file.stat.mtime,
    frontmatter: app.metadataCache.getFileCache(file)?.frontmatter,
  });

  return {
    get notes() {
      return app.vault.getMarkdownFiles().map(recordOf);
    },
    noteAt: (path) => {
      const file = app.vault.getAbstractFileByPath(path);
      return file instanceof TFile ? recordOf(file) : undefined;
    },
    createNote: async (path, frontmatter) => {
      await app.vault.create(path, `---\n${stringifyYaml(frontmatter)}---\n`);
    },
    processFrontmatter: (path, update) =>
      app.fileManager.processFrontMatter(fileAt(path), update),
    renameNote: (path, newPath) =>
      app.fileManager.renameFile(fileAt(path), newPath),
    trashNote: (path) => app.fileManager.trashFile(fileAt(path)),
    ensureFolder: async (folder) => {
      let path = "";
      for (const segment of folder.split("/")) {
        path = path ? `${path}/${segment}` : segment;
        const existing = app.vault.getAbstractFileByPath(path);
        if (existing instanceof TFolder) continue;
        if (existing instanceof TFile) {
          throw new Error(`Can't create folder ${path}, a file has that name.`);
        }
        await app.vault.createFolder(path);
      }
    },
    linkText: (path, sourcePath) =>
      app.metadataCache.fileToLinktext(fileAt(path), sourcePath),
    resolveLink: (linkPath, sourcePath) =>
      app.metadataCache.getFirstLinkpathDest(linkPath, sourcePath)?.path,
  };
}
