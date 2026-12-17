# seanw.me

A personal URL shortener: Next.js 15 on AWS Amplify, with Supabase (free tier) for the database and auth.

- `seanw.me/` is a "nothing to see here" page
- `seanw.me/<slug>` redirects to the destination
- `seanw.me/<slug>+` shows a public preview of the link (Bitly-style)
- `seanw.me/tycho` is the admin portal, and `seanw.me/tycho/sign-in` is the sign-in page. There's no sign-up.

## Features

| Bitly feature | Here |
| --- | --- |
| Short links with random or custom back-halves | ✅ Case-sensitive, 1–64 characters |
| Edit the destination after sharing | ✅ |
| Titles (fetched from the page automatically), tags and notes | ✅ |
| Search, filter by tag, sort, archive | ✅ |
| Click analytics: over time, referrers, countries, cities, devices, browsers, operating systems | ✅ Bots and link previews are filtered out |
| QR codes with custom colors, as PNG or SVG | ✅ Scans are tracked separately from clicks |
| UTM builder | ✅ |
| Link preview by adding `+` | ✅ |
| Bulk shortening | ✅ Up to 200 links at a time |
| CSV export of links and clicks | ✅ |
| Password-protected links | ✅ |
| Expiry by date or click count, with an optional fallback URL | ✅ |
| Query parameters passed through to the destination | ✅ Can be turned off per link |
| 301/302/307/308 redirect choice | ✅ The default is 302, so every click is counted |

## Setup

### 1. Supabase

1. Create a free project at [supabase.com](https://supabase.com).
2. In **SQL Editor**, run [`supabase/migrations/20261119000000_init.sql`](supabase/migrations/20261119000000_init.sql).
3. Go to **Authentication → Sign In / Providers** and turn **off** "Allow new users to sign up".
4. Go to **Authentication → Users → Add user → Create new user**, enter your email address and a password, and check "Auto Confirm User".
5. Go to **Authentication → URL Configuration** and set the Site URL to `https://seanw.me`.
6. Go to **Project Settings → API Keys → Publishable and secret API keys**. Copy the publishable key (`sb_publishable_…`) and the secret key (`sb_secret_…`). This app uses the [new API keys](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys), not the deprecated `anon`/`service_role` JWTs. Once it's deployed, you can deactivate the legacy keys.

### 2. Local development

```bash
cp .env.example .env.local   # fill in the values
npm install
npm run dev
```

### 3. AWS Amplify

1. In Amplify Hosting, choose **Deploy an app**, connect this GitHub repo, and pick the `main` branch. Amplify reads `amplify.yml` and detects Next.js SSR.
2. Under **Environment variables**, add every variable from `.env.example`. The build writes the server-only ones into `.env.production`, because Amplify's SSR runtime doesn't receive console environment variables directly.
3. Under **Custom domains**, add `seanw.me` and follow the DNS steps.

> Amplify Hosting officially supports Next.js up to version 15. That's why this project uses Next 15 and `middleware.ts`.

### 4. Daily keep-alive

Supabase pauses free projects after 7 days without activity. `.github/workflows/keepalive.yml` calls `https://seanw.me/api/keepalive` once a day. That endpoint writes a row to the `heartbeat` table and deletes rows older than 90 days.

In the GitHub repo, go to **Settings → Secrets and variables → Actions** and add a `CRON_SECRET` secret with the same value as in Amplify. You can run it on demand from the **Actions** tab ("Run workflow").

> GitHub disables scheduled workflows in **public** repos after 60 days with no commits. If this repo is public, re-enable the workflow when GitHub emails you, or move the ping to AWS (an EventBridge rule with an API destination).

See [doc/heartbeat.md](doc/heartbeat.md) for setup, testing and troubleshooting.

## Files

`seanw.me/tycho/files` stores images (JPEG, PNG, WebP, GIF, AVIF, TIFF, SVG), PDFs, ebooks (EPUB, MOBI, AZW, AZW3, FB2), audio, video and archives (ZIP, RAR, 7z, TAR, GZIP, BZIP2, XZ, and the comic formats CBZ, CBR, CB7, CBT). Images can be up to 50 MB and other files up to 5 GB. HEIC isn't supported. Images and PDFs (first page) get thumbnails. Files can be marked hidden (checkbox on the file page, a Hide button for a selection, or "Hide these files" when uploading). The **Hidden files** switch at the top of Files, Collections and Trash shows or hides them in lists, tags and counts; it is per browser and off by default. OPDS feeds always include hidden files.

- Bytes live in a private S3 bucket under `files/<sha256>/`; metadata, tags and collections live in Supabase.
- The browser uploads straight to S3. Files over 50 MB go in 16 MB parts.
- Up to 50 MB, the server verifies the file's hash and makes thumbnails. Larger files are never loaded by the server, so their hash isn't re-checked. For a large PDF it fetches only what page one needs.
- Add a bucket lifecycle rule that aborts incomplete multipart uploads, or an interrupted upload's parts are stored (and billed) indefinitely.
- Uploading an identical file again doesn't duplicate it. It applies the new tags and collection, and restores it from the trash.
- Trashing only marks the row. Nothing is permanently deleted yet.
- EXIF is saved, including GPS location. The original file is stored unchanged.

Setup:

1. Run [`supabase/migrations/20261207000000_files.sql`](supabase/migrations/20261207000000_files.sql) in the Supabase SQL editor.
2. Run `scripts/setup-s3.sh <bucket-name> <amplify-app-id> [region]`.
3. Add the `FILES_S3_*` variables from `.env.example` to Amplify and `.env.local`.

If you create the bucket yourself, skip step 2. It needs public access blocked, a CORS rule allowing `PUT` with `content-type` from the site and `http://localhost:3000`, and credentials allowed to get, put and delete under `files/*`.

## Bookmarks

`seanw.me/tycho` is the bookmarks home: favorites pinned at the top, then groups you can create, rename, reorder (drag, or the arrow buttons) and fill by dragging bookmarks between them. Each bookmark can be edited inline, starred, searched and filtered by tag, and given a short link.

Save from Chrome with the extension in [`extension/`](extension/README.md). It posts to `/api/bookmarks`, which is outside the `/tycho` login and checks `Authorization: Bearer <BOOKMARKS_TOKEN>` instead (no token or a wrong one gets 401). Saving a URL that's already bookmarked updates it.

Setup: run [`supabase/migrations/20261212000000_bookmarks.sql`](supabase/migrations/20261212000000_bookmarks.sql), then set `BOOKMARKS_TOKEN` (`openssl rand -hex 32`) in Amplify and `.env.local`.

Link analytics (clicks, QR scans, chart, breakdowns, top links) now sit at the top of `/tycho/links`.

## Analytics notes

- **Location**: country, region and city come from CloudFront viewer headers on Amplify. Vercel and Cloudflare headers also work. If a host doesn't send them, location shows as "Unknown".
- **Bots**: crawlers and link unfurlers (Slack, iMessage, X and others) are logged but excluded from counts and from click limits.
- **301 links**: browsers cache permanent redirects, so repeat visits from the same browser aren't counted.

## Project layout

```
src/app/                       routes only: thin pages and handlers that compose features
  [slug]/route.ts              redirect hot path (one Supabase RPC: resolve_link)
  info/[slug]                  "+" preview page
  unlock/[slug]                password prompt
  gone                         missing/expired page
  api/keepalive                daily heartbeat
  feeds/opds/[token]           OPDS feed routes
  tycho/sign-in                sign-in
  tycho/(admin)                dashboard, links, files, collections, trash
src/features/<name>/           one self-contained slice per capability, public surface is index.ts
  files/                       library: upload, S3, thumbnails, covers, tags, collections, hidden
  opds/                        OPDS 1.2 / 2.0 feeds (imports the files barrel)
  links/                       short links, click logging, analytics, CSV, QR
  bookmarks/                   bookmarks, groups, the /api/bookmarks endpoint for the extension
extension/                     private Chrome extension (Manifest V3), loaded unpacked
src/components/                shared UI only: primitives/, composites/, templates/ (layout shells)
src/lib/                       shared: auth, env, format, tags, supabase clients
src/middleware.ts              Supabase session refresh and auth gate for /tycho
supabase/migrations            schema, RLS, and the resolve_link and link_stats functions
```
