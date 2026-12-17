import { isSavable, saveBookmark } from "./lib.js";

const MENU_ID = "save-to-seanwme";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: MENU_ID, title: "Save to seanw.me", contexts: ["page", "link"] });
});

/** Tiny feedback on the toolbar icon: a tick or a bang for a few seconds. */
function flash(ok, tabId) {
  chrome.action.setBadgeBackgroundColor({ color: ok ? "#16a34a" : "#dc2626" });
  chrome.action.setBadgeText({ text: ok ? "✓" : "!", tabId });
  setTimeout(() => chrome.action.setBadgeText({ text: "", tabId }), 3000);
}

async function quickSave(url, title, favicon, tabId) {
  if (!isSavable(url)) return flash(false, tabId);
  const result = await saveBookmark({ url, title, favicon });
  flash(result.ok, tabId);
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID) return;
  if (info.linkUrl) quickSave(info.linkUrl, info.selectionText || undefined, undefined, tab?.id);
  else quickSave(tab?.url, tab?.title, tab?.favIconUrl, tab?.id);
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "quick-save") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) quickSave(tab.url, tab.title, tab.favIconUrl, tab.id);
});
