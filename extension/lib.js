// Shared by the popup, the options page and the background worker.

export const DEFAULT_SITE = "https://seanw.me";

export async function getConfig() {
  const { site = DEFAULT_SITE, token = "" } = await chrome.storage.sync.get(["site", "token"]);
  return { site: site.replace(/\/$/, ""), token };
}

/** POST a bookmark. Resolves to { ok, status, data }; never throws for HTTP errors. */
export async function saveBookmark(payload) {
  const { site, token } = await getConfig();
  if (!token) return { ok: false, status: 0, data: { error: "Add your token on the options page first." } };
  try {
    const res = await fetch(`${site}/api/bookmarks`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) data.error = "The token was rejected. Check it on the options page.";
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: `Couldn't reach ${site}. Check the site URL and your connection.` } };
  }
}

export const isSavable = (url) => /^https?:\/\//i.test(url ?? "");
