# Oogle

Google Tasks, Calendar and Drive integration for Obsidian.

## Development

Tool versions are managed by [mise](https://mise.jdx.dev).

```bash
mise install
pnpm install
cp .env.example .env
# Update .env file as necessary.
pnpm dev
```

Install the [Hot Reload](https://github.com/pjeby/hot-reload) plugin in the test vault to reload on every build.

## Release

```bash
pnpm bump 1.2.3
git commit -am "Release 1.2.3" && git tag 1.2.3 && git push --follow-tags
```

The release workflow builds and drafts a GitHub release.
