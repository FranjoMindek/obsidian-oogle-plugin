# Auth worker

Stateless Cloudflare Worker between Oogle and Google's token endpoint.

- `GET /callback`: Google redirects here. The page forwards `code`, `state` and `error` to `obsidian://oogle-auth`.
- `POST /token`: takes an `authorization_code` or `refresh_token` grant, adds the client ID and secret, forwards it to Google and returns the answer unchanged.

It stores and logs nothing. Observability is off in `wrangler.jsonc`.

## Setup

Deploy first, the Google client needs the worker's URL.

1. Deploy the worker:
   ```bash
   pnpm wrangler login
   pnpm run deploy
   ```
2. Obtain Google secrets, in the Google Cloud console:
   - Enable the Google Tasks, Google Calendar and Google Drive APIs.
   - **Google Auth Platform → Branding**: app name, support email, homepage, privacy policy, authorized domain of the worker.
   - **Audience**: External. Add yourself as a test user.
   - **Data access**: add `openid`, `email`, `.../auth/tasks`, `.../auth/calendar.events`, `.../auth/calendar.calendarlist.readonly`, `.../auth/drive.file`.
   - **Clients**: create a **Web application** client with the redirect URIs `https://<worker host>/callback` and `http://localhost:8787/callback`. Copy the secret right away, Google only shows it in full once.
3. Give the worker the client's credentials:
   ```bash
   pnpm wrangler secret put GOOGLE_CLIENT_ID
   pnpm wrangler secret put GOOGLE_CLIENT_SECRET
   ```

## Local dev

```bash
cp .dev.vars.example .dev.vars
pnpm dev
```

Fill in the Web client's ID and secret in `.dev.vars`, then set `VITE_OAUTH_CLIENT_URL=http://localhost:8787` in `packages/plugin/.env`.
