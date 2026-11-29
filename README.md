# Oogle

Google Tasks, Calendar and Drive integration for Obsidian.

## Privacy

- Oogle only talks to Google for features you allow, on accounts you connect.
- Sign in goes through Oogle's sign in service (`packages/auth-worker`). It adds Oogle's app credentials to the token request and passes Google's answer back. It stores and logs nothing.
- Tasks, events and files travel straight between Obsidian and Google.
- Tokens live in each device's secret storage.
- To allow less, disconnect the account and connect it again with only what you need. Google doesn't let apps give up a single permission.
- No telemetry.

## Development

Tool versions are managed by [mise](https://mise.jdx.dev).

```bash
mise install
pnpm install
cp packages/plugin/.env.example packages/plugin/.env
# Fill in packages/plugin/.env.
pnpm dev
```

Install the [Hot Reload](https://github.com/pjeby/hot-reload) plugin in the test vault to reload on every build.

### Packages

- `packages/plugin`: the Obsidian plugin.
- `packages/auth-worker`: Cloudflare Worker for the sign in callback and token exchange. See its [README](packages/auth-worker/README.md).

## Release

```bash
pnpm bump 1.2.3
git commit -am "Release 1.2.3" && git tag 1.2.3 && git push --follow-tags
```

The release workflow builds and drafts a GitHub release. It reads `VITE_GOOGLE_CLIENT_ID` and `VITE_OAUTH_CLIENT_URL` from the repository's Actions variables.
