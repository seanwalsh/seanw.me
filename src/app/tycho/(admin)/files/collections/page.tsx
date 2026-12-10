import type { Metadata } from "next";
import Link from "next/link";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { FeedLink } from "@/components/files/feed-link";
import { HiddenToggle } from "@/components/files/hidden-toggle";
import { requireAdmin } from "@/lib/auth";
import { showHidden } from "@/lib/files/hidden";
import { SITE_URL } from "@/lib/env";
import { createCollection, createFeed, deleteCollection, regenerateFeedLink } from "../actions";

export const metadata: Metadata = { title: "Collections" };

export default async function Collections() {
  const { supabase } = await requireAdmin();
  const shown = await showHidden();
  const { data, error } = await supabase.rpc("collection_summaries", { p_include_hidden: shown });
  const collections = (data ?? []) as { id: string; name: string; file_count: number }[];
  const { data: kinds } = await supabase.from("collections").select("id, kind, feed_token");
  const feedTokens = new Map((kinds ?? []).filter((k) => k.kind === "opds").map((k) => [k.id as string, k.feed_token as string]));

  return (
    <div className="space-y-6">
      <Link href="/tycho/files" className="text-sm text-muted hover:text-fg">
        ← Files
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Collections</h1>
        <HiddenToggle shown={shown} />
      </div>

      <form action={createCollection} className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <label htmlFor="name" className="label">
            New collection
          </label>
          <input id="name" name="name" required maxLength={100} className="input" autoComplete="off" />
        </div>
        <button type="submit" className="btn-primary">
          Create
        </button>
      </form>

      <form action={createFeed} className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <label htmlFor="feed-name" className="label">
            New OPDS feed
          </label>
          <input id="feed-name" name="name" required maxLength={100} className="input" autoComplete="off" />
          <p className="hint">A collection that reader apps can browse and download from through a secret link.</p>
        </div>
        <button type="submit" className="btn-secondary">
          Create feed
        </button>
      </form>

      {error && <p className="text-sm text-danger">{error.message}</p>}
      {!error && collections.length === 0 && <div className="card p-10 text-center text-sm text-muted">No collections yet.</div>}
      <ul className="space-y-2">
        {collections.map((c) => {
          const n = Number(c.file_count);
          const token = feedTokens.get(c.id);
          return (
            <li key={c.id} className="card space-y-3 p-4">
              <div className="flex items-center justify-between gap-4">
                <Link href={`/tycho/files?collection=${c.id}`} className="min-w-0 flex-1 hover:underline">
                  <span className="block truncate font-medium">
                    {c.name}
                    {token && <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-xs font-normal text-muted">OPDS feed</span>}
                  </span>
                  <span className="text-xs text-muted">
                    {n} {n === 1 ? "file" : "files"}
                  </span>
                </Link>
                <ConfirmAction
                  action={deleteCollection.bind(null, c.id)}
                  label="Delete"
                  confirmLabel={token ? "Delete feed, keep files" : "Delete collection, keep files"}
                />
              </div>
              {token && (
                <div className="space-y-2 border-t border-border pt-3 text-sm">
                  <p className="text-xs text-muted">
                    Anyone with this link can read and download every file in the feed. Paste it into a reader app.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <FeedLink url={`${SITE_URL}/feeds/opds/${token}`} name={c.name} />
                    <ConfirmAction
                      action={regenerateFeedLink.bind(null, c.id)}
                      label="New link"
                      confirmLabel="Replace link, cut off old one"
                      className="btn-ghost"
                    />
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
