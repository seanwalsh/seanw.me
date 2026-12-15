# Heartbeat (Supabase keep-alive)

Supabase pauses free-tier projects after 7 days without activity. A paused project means every short link stops redirecting until you restore it by hand. The heartbeat writes one row to the database every day, so the project never goes idle.

## How it works

```
GitHub Actions (daily, 13:17 UTC)
  └─ GET https://seanw.me/api/keepalive?source=github
       Authorization: Bearer <CRON_SECRET>
         └─ Next.js route (src/app/api/keepalive/route.ts)
              ├─ checks the bearer token against CRON_SECRET
              ├─ inserts a row into public.heartbeat (secret key, bypasses RLS)
              └─ deletes heartbeat rows older than 90 days
```

| Piece | Where |
| --- | --- |
| Schedule | `.github/workflows/keepalive.yml` |
| Endpoint | `src/app/api/keepalive/route.ts` (accepts `GET` and `POST`) |
| Table | `public.heartbeat` (`id`, `pinged_at`, `source`), created in `supabase/migrations/20261119000000_init.sql`. RLS is on with no policies, so only the secret key can read or write it. |

The endpoint returns:

- `200 {"ok": true, "id": …, "pinged_at": …}` when the row was written.
- `401 {"error": "unauthorized"}` when the token is missing or wrong, or when `CRON_SECRET` isn't set on the server.
- `500 {"ok": false, "error": …}` when Supabase rejected the insert.

## Setup

### 1. Create a secret

The secret is any long random string. Generate one:

```bash
openssl rand -hex 32
```

Use the same value in every place below. Don't reuse the value from `.env.local`; production should have its own.

### 2. Add it to Amplify

In the Amplify console, open the app and go to **Hosting → Environment variables**. Add:

| Variable | Value |
| --- | --- |
| `CRON_SECRET` | the secret from step 1 |
| `SUPABASE_SECRET_KEY` | your `sb_secret_…` key (needed to write the row) |

`amplify.yml` copies these into `.env.production` at build time, because Amplify's SSR runtime doesn't receive console variables directly. **Redeploy after adding or changing them**, or the running app won't see the new values.

### 3. Add it to GitHub

In the GitHub repo, go to **Settings → Secrets and variables → Actions**.

- **Secrets** tab → **New repository secret**: name `CRON_SECRET`, value from step 1.
- **Variables** tab (optional): add `SITE_URL` only if the site isn't at `https://seanw.me`, such as an Amplify preview URL. Don't add a trailing slash.

### 4. Test it

Run the workflow by hand: **Actions → Supabase keep-alive → Run workflow**. A green run means the row was written. You can also call the endpoint yourself:

```bash
curl -i -H "Authorization: Bearer $CRON_SECRET" "https://seanw.me/api/keepalive?source=manual"
```

Then confirm the row in Supabase (**Table Editor → heartbeat**), or with the CLI:

```bash
npx supabase db query --remote --read-only \
  "select id, pinged_at, source from public.heartbeat order by pinged_at desc limit 5"
```

## Local testing

With `npm run dev` running and `CRON_SECRET` set in `.env.local`:

```bash
source <(grep '^CRON_SECRET=' .env.local) && \
  curl -s -H "Authorization: Bearer $CRON_SECRET" "http://localhost:3000/api/keepalive?source=local"
```

Local calls write to the same Supabase project as production, so they count as activity too.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Workflow fails with `401` | The GitHub secret and the Amplify variable don't match, or Amplify wasn't redeployed after setting `CRON_SECRET`. |
| Workflow fails with `500` | `SUPABASE_SECRET_KEY` is missing or wrong in Amplify, or the Supabase project is already paused. Restore it from the Supabase dashboard, then re-run. |
| Workflow fails with a connection error or `404` | `SITE_URL` points to the wrong host, or the site isn't deployed yet. |
| Workflow stopped running on its own | GitHub disables scheduled workflows in **public** repos after 60 days with no commits. GitHub emails you first; re-enable it under **Actions → Supabase keep-alive → Enable workflow**. Private repos aren't affected. |
| Runs start late | GitHub Actions schedules can run late when GitHub is under heavy load. A late run doesn't matter, because a project only pauses after 7 days with no activity. |

## Changing the schedule

Edit the cron line in `.github/workflows/keepalive.yml`. It's in UTC. Once a day is plenty; anything more often than every 6 days keeps the project awake.

## Alternative: run it from AWS

If you'd rather not depend on GitHub Actions, for example because the repo is public and rarely committed to, call the same endpoint from **Amazon EventBridge**:

1. Under **EventBridge → API destinations**, create a **connection** with API key authorization: header `Authorization`, value `Bearer <CRON_SECRET>`.
2. Create an **API destination** that uses that connection, with endpoint `https://seanw.me/api/keepalive?source=aws` and method `GET`.
3. Under **Rules**, create a rule with a schedule such as `rate(1 day)` and set the API destination as its target.

Then disable the GitHub workflow, or leave it on as a backup. Two pings a day do no harm.
