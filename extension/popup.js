import { getConfig, isSavable, saveBookmark } from "./lib.js";

const $ = (id) => document.getElementById(id);
const status = (text, kind) => {
  const el = $("status");
  el.hidden = false;
  el.className = `status ${kind}`;
  el.replaceChildren(text);
  return el;
};
let favicon;

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
if (tab && isSavable(tab.url)) {
  $("url").value = tab.url;
  $("title").value = tab.title ?? "";
  favicon = tab.favIconUrl;
} else {
  status("This page can't be bookmarked. Only http and https pages can.", "err");
  $("save").disabled = true;
}
if (!(await getConfig()).token) status("Add your site URL and token on the options page first.", "err");

$("options").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("save").disabled = true;
  const { ok, data } = await saveBookmark({
    url: $("url").value,
    title: $("title").value,
    note: $("note").value,
    tags: $("tags").value,
    favorite: $("favorite").checked,
    shortLink: $("shortLink").checked,
    favicon,
  });
  $("save").disabled = false;
  if (!ok) return status(data.error ?? "Couldn't save.", "err");

  const el = status(data.created ? "Saved." : "Already saved, updated.", "ok");
  if (data.shortUrl) {
    const code = document.createElement("div");
    code.className = "short";
    code.textContent = data.shortUrl;
    const copy = document.createElement("button");
    copy.type = "button";
    copy.textContent = "Copy short link";
    copy.addEventListener("click", async () => {
      await navigator.clipboard.writeText(data.shortUrl);
      copy.textContent = "Copied";
    });
    el.append(" ", code, copy);
    navigator.clipboard.writeText(data.shortUrl).catch(() => {});
  }
});
