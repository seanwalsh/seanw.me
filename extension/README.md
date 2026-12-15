# Save to seanw.me (Chrome extension)

A private Manifest V3 extension. It saves the current tab to your Tycho bookmarks, optionally with a short link. It is loaded unpacked and never published.

## Install

1. Pick a long random token and set it as `BOOKMARKS_TOKEN` in Amplify and `.env.local` (`openssl rand -hex 32`). Redeploy so the site sees it.
2. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select this `extension/` folder.
3. Open the extension's **Options** page (click the puzzle-piece icon in the toolbar, then the three-dot menu next to the extension, then **Options**; it is not in the **Details** view), enter the site URL (`https://seanw.me`) and the token, and press **Save and test**.

For local testing use `http://localhost:3000` as the site URL.

## Use

- **Toolbar button** (or `Alt+Shift+S`): opens the popup, pre-filled with the tab's address and title. Add a note, tags, favorite it, or tick **Also create a short link**. The short link is shown and copied.
- **Right-click** a page or link and choose **Save to seanw.me**: saves straight away. The toolbar icon shows a tick or a bang.
- **`Alt+Shift+D`**: saves the current tab straight away. Change shortcuts at `chrome://extensions/shortcuts`.

Saving an address that's already bookmarked updates that bookmark instead of making a copy.

## API

`POST /api/bookmarks` with `Authorization: Bearer <BOOKMARKS_TOKEN>` and a JSON body: `url` (required), `title`, `note`, `tags` (array or comma string), `favorite`, `favicon`, `shortLink`. Responds `201` (new) or `200` (updated) with `{ id, url, title, shortUrl }`. Without a valid token it answers `401`. `GET /api/bookmarks` with the token returns `{ ok: true }` (used by the options page).
