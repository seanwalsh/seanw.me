"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ConfirmAction } from "@/components/primitives/confirm-action";
import { CopyButton } from "@/components/primitives/copy-button";
import { deleteBookmark, setFavorite, updateBookmark, createShortLink } from "@/features/bookmarks/lib/actions";
import type { Bookmark, Group } from "@/features/bookmarks/types";

const hostOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
};
const faviconOf = (b: Bookmark) => b.favicon ?? `https://www.google.com/s2/favicons?domain=${hostOf(b.url)}&sz=64`;

export function BookmarkItem({
  bookmark: b,
  groups,
  siteUrl,
  dragProps,
}: {
  bookmark: Bookmark;
  groups: Group[];
  siteUrl: string;
  dragProps?: React.HTMLAttributes<HTMLLIElement> & { draggable?: boolean };
}) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const short = b.link ? `${siteUrl}/${b.link.slug}` : null;

  if (editing) {
    return (
      <li className="card p-4">
        <form
          className="grid gap-3 sm:grid-cols-2"
          action={(form) =>
            start(async () => {
              const result = await updateBookmark(b.id, form);
              if (result.error) setError(result.error);
              else setEditing(false);
            })
          }
        >
          <label className="sm:col-span-2">
            <span className="label">Address</span>
            <input name="url" defaultValue={b.url} className="input" required />
          </label>
          <label>
            <span className="label">Title</span>
            <input name="title" defaultValue={b.title ?? ""} className="input" />
          </label>
          <label>
            <span className="label">Group</span>
            <select name="group_id" defaultValue={b.group_id ?? ""} className="input">
              <option value="">Ungrouped</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <label className="sm:col-span-2">
            <span className="label">Note</span>
            <textarea name="note" defaultValue={b.note ?? ""} rows={2} className="input" />
          </label>
          <label className="sm:col-span-2">
            <span className="label">Tags (comma separated)</span>
            <input name="tags" defaultValue={b.tags.join(", ")} className="input" />
          </label>
          {error && (
            <p role="alert" className="text-sm text-danger sm:col-span-2">
              {error}
            </p>
          )}
          <div className="flex gap-2 sm:col-span-2">
            <button type="submit" className="btn-primary" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </button>
            <button type="button" className="btn-ghost" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="card flex items-start gap-3 p-3" {...dragProps}>
      {/* eslint-disable-next-line @next/next/no-img-element -- tiny remote favicon */}
      <img src={faviconOf(b)} alt="" width={20} height={20} className="mt-0.5 size-5 shrink-0 rounded" loading="lazy" />
      <div className="min-w-0 flex-1">
        <a href={b.url} target="_blank" rel="noopener noreferrer" className="block truncate font-medium hover:underline">
          {b.title || hostOf(b.url)}
        </a>
        <p className="truncate text-xs text-muted">{hostOf(b.url)}</p>
        {b.note && <p className="mt-1 text-sm text-muted">{b.note}</p>}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          {b.tags.map((t) => (
            <Link key={t} href={`/tycho?tag=${encodeURIComponent(t)}`} className="hover:text-fg">
              #{t}
            </Link>
          ))}
          {short && <span className="font-mono text-accent">{short.replace(/^https?:\/\//, "")}</span>}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
        {short ? (
          <CopyButton text={short} label="Copy short link" className="btn-ghost" />
        ) : (
          <button type="button" className="btn-ghost" disabled={pending} onClick={() => start(() => createShortLink(b.id))}>
            Shorten
          </button>
        )}
        <button
          type="button"
          className="btn-ghost"
          aria-pressed={b.is_favorite}
          aria-label={b.is_favorite ? "Remove from favorites" : "Add to favorites"}
          title={b.is_favorite ? "Remove from favorites" : "Add to favorites"}
          disabled={pending}
          onClick={() => start(() => setFavorite(b.id, !b.is_favorite))}
        >
          <span aria-hidden>{b.is_favorite ? "★" : "☆"}</span>
        </button>
        <button type="button" className="btn-ghost" onClick={() => setEditing(true)}>
          Edit
        </button>
        <ConfirmAction action={() => deleteBookmark(b.id)} label="Delete" confirmLabel="Delete bookmark" className="btn-ghost" />
      </div>
    </li>
  );
}
