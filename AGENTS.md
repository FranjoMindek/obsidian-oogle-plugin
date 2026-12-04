# Oogle

Obsidian community plugin integrating Google Tasks, Calendar and Drive.
Must work on desktop and mobile (`isDesktopOnly: false`).

## Repo layout

pnpm workspace:

- `packages/plugin`: the Obsidian plugin.
- `packages/auth-worker`: Cloudflare Worker serving the OAuth callback page and token proxy.
- `manifest.json` and `versions.json` stay at the repo root, where Obsidian reads them.
- Deployment config (Google client ID, auth worker URL) is never in code, so forks can self host. Local builds read `packages/plugin/.env`, releases read GitHub repository variables. Worker credentials are Wrangler secrets.

## Tooling

- Tooling versions (Node, pnpm, etc.) are pinned in `mise.toml`.
- Vite (library mode) builds a single CJS bundle into `packages/plugin/dist/` (`main.js`, `manifest.json`, `styles.css`).
- Workers use Wrangler. `.dev.vars` holds local worker secrets.

```bash
pnpm dev           # plugin watch build
pnpm build
pnpm typecheck
pnpm lint          # eslint-plugin-obsidianmd for the plugin, typescript-eslint for workers
pnpm format        # prettier, .editorconfig
pnpm test          # vitest in every package
pnpm bump patch    # or minor, major, 1.2.3. Updates package.json files, manifest.json, versions.json
```

Always typecheck, lint, format, test and build before reporting done.

## Code conventions

- Code is organized by domain.
- Within a domain, files are vertical slices: one job each, with its own UI, modals and logic. `src/<domain>/shared/` holds what several slices of that domain need, `src/obsidian/` holds Obsidian adapters and workarounds, `src/shared/` holds general helpers with no Google or Obsidian knowledge.
- Always order modules in top-down order. Exports and most abstract concepts go first.
- `src/main.ts` only wires features together.

- No Node or Electron APIs; they break mobile.
- Keep startup light: defer heavy work, debounce reactions to vault events.
- Prefer small, browser-compatible dependencies.
- Register every event, DOM listener and interval with `this.register*` so unload is clean.

- Tests live in each package's `test/`, mirroring its `src/` structure.
- Validate untrusted data (stored settings, local storage, API answers, frontmatter) with Valibot schemas, never hand-written `typeof` checks. Shared helpers live in `src/shared/valibot.ts`; one bad entry shouldn't throw away the rest. Functions that run a schema are named `parse…`, so it's clear they validate rather than just read.
- Rich views use Solid 2 (`solid-js`, `@solidjs/web`), as `.tsx` components in kebab-case files. Components only render; state lives in a model of signals and memos, split into slices of actions per job (see `src/google/calendar/view/model/`), and logic stays in tested `.ts` modules. Follow Solid 2's APIs: effects take a compute and an effect function, `onSettled` instead of `onMount`, `class` objects instead of `classList`, lowercase `tabindex`/`readonly`. `eslint-plugin-solid`'s v2 rules check this. Code that changes the DOM directly (like drag previews) creates its own elements instead of moving Solid's.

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
- No telemetry.

## References

- API docs: https://docs.obsidian.md
- Developer policies: https://docs.obsidian.md/Developer+policies
- Plugin guidelines: https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines
- Submission requirements: https://docs.obsidian.md/Plugins/Releasing/Submission+requirements+for+plugins
- Style guide: https://help.obsidian.md/style-guide
