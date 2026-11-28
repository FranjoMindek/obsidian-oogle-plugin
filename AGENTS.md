# Oogle

Obsidian community plugin integrating Google Tasks, Calendar and Drive.
Must work on desktop and mobile (`isDesktopOnly: false`).

## Tooling

- Tooling versions (Node, pnpm) are pinned in `mise.toml`.
- Vite (library mode) builds a single CJS bundle into `dist/` (`main.js`, `manifest.json`, `styles.css`).

```bash
pnpm dev           # watch build
pnpm build
pnpm typecheck
pnpm lint          # eslint-plugin-obsidianmd
pnpm format        # prettier, .editorconfig
pnpm test          # vitest
pnpm bump 1.2.3    # updates package.json, manifest.json, versions.json
```

Always typecheck, lint, format, test and build before reporting done.

## Code conventions

- Code is organized by domain.
- Always order modules in top-down order. Exports and most abstract concepts go first.
- Each feature exposes one `register<Feature>(plugin)` entry point and owns its slice of settings and setting definitions.
- `src/main.ts` only wires features together. `src/settings.ts` and `src/settings-tab.ts` compose the per-domain settings.

- No Node or Electron APIs; they break mobile.
- Keep startup light: defer heavy work, debounce reactions to vault events.
- Prefer small, browser-compatible dependencies.
- Register every event, DOM listener and interval with `this.register*` so unload is clean.
- Settings: `declare settings: OogleSettings` on the plugin, parse stored data through `parseSettings` in `src/settings.ts`.

- Tests live in `test/`, mirroring the `src/` structure.
- Keep pure logic free of `obsidian` imports so it can be unit tested. Extend `test/obsidian-mock.ts` only when a test needs it.

## Obsidian rules

- Never change the plugin `id` or released command IDs.
- Keep `minAppVersion` in `manifest.json` accurate when using newer APIs.
- Release: `pnpm bump <version>`, commit, tag with the bare version (no `v`), push.
- UI copy: sentence case, short, no jargon. Use **bold** for UI labels and **Settings → Community plugins** for navigation.

## Obsidian APIs to prefer

- HTTP: `requestUrl` instead of `fetch`. It bypasses CORS and works the same on desktop and mobile.
- OAuth tokens and other secrets: `app.secretStorage`, never `data.json`.
- Editing notes: `vault.process` for content and `fileManager.processFrontMatter` for frontmatter, so edits are atomic. Prefer the `Vault` API over `vault.adapter`.
- User-supplied paths: run through `normalizePath`.
- Per-device behavior: `Platform` (`isMobile`, `isDesktop`, ...).
- Styling: CSS classes in `styles.css` using Obsidian CSS variables, so themes apply.

## Privacy

This plugin talks to Google by design, so:

- Only call Google APIs for features the user enabled, for accounts they connected.
- Disclose what is sent and where in `README.md` and in settings.
- No telemetry. Never send vault contents beyond what a feature explicitly syncs.

## References

- API docs: https://docs.obsidian.md
- Developer policies: https://docs.obsidian.md/Developer+policies
- Plugin guidelines: https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines
- Manifest validation: https://github.com/obsidianmd/obsidian-releases/blob/master/.github/workflows/validate-plugin-entry.yml
- Style guide: https://help.obsidian.md/style-guide
