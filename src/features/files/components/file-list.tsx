"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { addTags, addToCollection, removeFromCollection, setHidden, setTrashed } from "@/features/files/lib/actions";
import { TagInput } from "@/features/files/components/tag-input";
import type { Collection } from "@/features/files/lib/shared";

/** Tags shown on a row before the rest fold into "+N". */
const ROW_TAGS = 3;

export type ListItem = {
  id: string;
  title: string;
  originalFilename: string;
  type: string;
  size: string;
  dimensions: string;
  added: string;
  tags: { name: string; href: string }[];
  hidden: boolean;
  thumbUrl: string | null;
};

export function FileList({
  items,
  collections,
  collectionId,
  allTags = [],
  trash = false,
}: {
  items: ListItem[];
  collections: Collection[];
  collectionId?: string;
  allTags?: string[];
  trash?: boolean;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [undo, setUndo] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();

  // Ignore selections for rows that have since left the list.
  const ids = selected.filter((id) => items.some((i) => i.id === id));
  const all = items.length > 0 && ids.length === items.length;

  const run = (action: () => Promise<void>) =>
    start(async () => {
      setFailed(false);
      try {
        await action();
      } catch {
        setFailed(true);
      }
    });

  // No confirmation: trashing can be undone.
  const trashFiles = (target: string[]) =>
    run(async () => {
      await setTrashed(target, true);
      setUndo(target);
      setSelected([]);
    });
  const restore = (target: string[]) =>
    run(async () => {
      await setTrashed(target, false);
      setUndo([]);
      setSelected([]);
    });

  return (
    <div className="space-y-3">
      {failed && (
        <p role="alert" className="text-sm text-danger">
          That didn&apos;t work. Try again.
        </p>
      )}
      {undo.length > 0 && (
        <div role="status" className="card flex items-center justify-between gap-3 px-4 py-2 text-sm">
          Moved {undo.length} {undo.length === 1 ? "file" : "files"} to the trash.
          <button type="button" className="btn-secondary" disabled={pending} onClick={() => restore(undo)}>
            Undo
          </button>
        </div>
      )}

      {items.length > 0 && (
        <div className="flex min-h-10 flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2 px-3">
            <input type="checkbox" checked={all} onChange={() => setSelected(all ? [] : items.map((i) => i.id))} />
            {ids.length ? `${ids.length} selected` : "Select all"}
          </label>
          {ids.length > 0 && trash && (
            <button type="button" className="btn-secondary" disabled={pending} onClick={() => restore(ids)}>
              Restore
            </button>
          )}
          {ids.length > 0 && !trash && (
            <>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(async () => {
                    await addTags(ids, tags.join(","));
                    setTags([]);
                  });
                }}
              >
                <label htmlFor="bulk-tags" className="sr-only">
                  Tags to add
                </label>
                <div className="w-56">
                  <TagInput id="bulk-tags" value={tags} onChange={setTags} suggestions={allTags} disabled={pending} />
                </div>
                <button type="submit" className="btn-secondary" disabled={pending || !tags.length}>
                  Add tags
                </button>
              </form>
              {collections.length > 0 && (
                <select
                  aria-label="Add to collection"
                  className="input w-auto"
                  value=""
                  disabled={pending}
                  onChange={(e) => {
                    const target = e.target.value;
                    run(() => addToCollection(ids, target));
                  }}
                >
                  <option value="">Add to collection…</option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
              {collectionId && (
                <button type="button" className="btn-secondary" disabled={pending} onClick={() => run(() => removeFromCollection(ids, collectionId))}>
                  Remove from collection
                </button>
              )}
              <button type="button" className="btn-secondary" disabled={pending} onClick={() => run(async () => { await setHidden(ids, true); setSelected([]); })}>
                Hide
              </button>
              <button type="button" className="btn-secondary" disabled={pending} onClick={() => run(async () => { await setHidden(ids, false); setSelected([]); })}>
                Unhide
              </button>
              <button type="button" className="btn-danger" disabled={pending} onClick={() => trashFiles(ids)}>
                Move to trash
              </button>
            </>
          )}
        </div>
      )}

      <ul className="space-y-2">
        {items.map((f) => (
          <li key={f.id} className="card flex items-center gap-3 p-3">
            <input
              type="checkbox"
              aria-label={`Select ${f.title}`}
              checked={ids.includes(f.id)}
              onChange={() => setSelected(ids.includes(f.id) ? ids.filter((i) => i !== f.id) : [...ids, f.id])}
            />
            <Link href={`/tycho/files/${f.id}`} tabIndex={-1} aria-hidden>
              {f.thumbUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- presigned S3 URL, already a thumbnail
                <img src={f.thumbUrl} alt="" width={56} height={56} loading="lazy" className="size-14 rounded-md bg-subtle object-cover" />
              ) : (
                <span className="flex size-14 items-center justify-center rounded-md bg-subtle text-xs font-semibold text-muted">{f.type}</span>
              )}
            </Link>
            <div className="min-w-0 flex-1">
              <Link href={`/tycho/files/${f.id}`} className="block truncate font-medium hover:underline">
                {f.title}
              </Link>
              <p className="truncate text-xs text-muted">{f.originalFilename}</p>
              <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted">
                {f.hidden && <span className="font-medium text-fg">Hidden</span>}
                <span>{f.type}</span>
                <span>{f.size}</span>
                {f.dimensions && <span>{f.dimensions}</span>}
                <span>{f.added}</span>
                {f.tags.slice(0, ROW_TAGS).map((t) => (
                  <Link key={t.name} href={t.href} className="hover:text-fg">
                    #{t.name}
                  </Link>
                ))}
                {f.tags.length > ROW_TAGS && (
                  <Link href={`/tycho/files/${f.id}`} title={f.tags.slice(ROW_TAGS).map((t) => `#${t.name}`).join(" ")} className="hover:text-fg">
                    +{f.tags.length - ROW_TAGS} more
                    <span className="sr-only"> tags on {f.title}</span>
                  </Link>
                )}
              </p>
            </div>
            <button type="button" className="btn-ghost" disabled={pending} onClick={() => (trash ? restore([f.id]) : trashFiles([f.id]))}>
              {trash ? "Restore" : "Trash"}
              <span className="sr-only"> {f.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
