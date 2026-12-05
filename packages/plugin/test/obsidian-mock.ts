// The obsidian package ships types only, so tests resolve "obsidian" to this file.
// Add stubs here as tests need them.
export class Plugin {}
export class PluginSettingTab {}
export class Setting {}

/** Messages of every notice shown, oldest first. Tests clear it. */
export const shownNotices: string[] = [];

export class Notice {
  constructor(message?: string) {
    if (message !== undefined) shownNotices.push(message);
  }
}

export function normalizePath(path: string): string {
  const normalized = path.replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
  return normalized === "" ? "/" : normalized;
}
