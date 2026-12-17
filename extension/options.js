import { DEFAULT_SITE, getConfig } from "./lib.js";

const $ = (id) => document.getElementById(id);
const status = (text, kind) => {
  const el = $("status");
  el.hidden = false;
  el.className = `status ${kind}`;
  el.textContent = text;
};

const saved = await getConfig();
$("site").value = saved.site || DEFAULT_SITE;
$("token").value = saved.token;

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const site = $("site").value.trim().replace(/\/$/, "");
  const token = $("token").value.trim();
  // The manifest covers seanw.me and localhost:3000; anything else needs the user's OK.
  const origin = `${new URL(site).origin}/*`;
  if (!(await chrome.permissions.contains({ origins: [origin] })) && !(await chrome.permissions.request({ origins: [origin] }))) {
    return status(`Permission to reach ${new URL(site).origin} was declined.`, "err");
  }
  await chrome.storage.sync.set({ site, token });
  try {
    const res = await fetch(`${site}/api/bookmarks`, { headers: { authorization: `Bearer ${token}` } });
    if (res.ok) status("Saved. The token works.", "ok");
    else if (res.status === 401) status("Saved, but the site rejected that token.", "err");
    else status(`Saved, but the site answered ${res.status}.`, "err");
  } catch {
    status(`Saved, but ${site} couldn't be reached.`, "err");
  }
});
