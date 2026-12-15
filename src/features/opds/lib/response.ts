/** Feeds sit behind a secret URL: keep them out of caches and search engines. */
export const QUIET = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

/** The same answer for a wrong token and a missing file, so a guess learns nothing. */
export const opdsNotFound = () => new Response("Not found", { status: 404, headers: QUIET });
