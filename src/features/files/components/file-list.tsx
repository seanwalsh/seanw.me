"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { addTags, addToCollection, downloadLinks, generateThumbnail, removeFromCollection, setHidden, setTrashed } from "@/features/files/lib/actions";
import { canSaveZip, chooseZipFile, downloadEach, writeZip } from "@/features/files/lib/download";
import { TagInput } from "@/features/files/components/tag-input";
import { formatBytes, type Collection, type FilesView } from "@/features/files/lib/shared";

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
  canThumbnail: boolean;
  thumbUrl: string | null;
};

type Regen = { done: number; total: number; failed: string[]; running: boolean };
type Download = {
  state: "running" | "done" | "stopped" | "failed";
  zip: boolean;
  file: number;
  total: number;
  bytes: number;
  totalBytes: number;
  skipped: string[];
};

export function FileList({
  items,
  collections,
  collectionId,
  allTags = [],
  view = "list",
  trash = false,
}: {
  items: ListItem[];
  collections: Collection[];
  collectionId?: string;
  allTags?: string[];
  view?: FilesView;
  trash?: boolean;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [undo, setUndo] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  // What the last bulk action did, shown above the selection bar so it's in view wherever the page is scrolled.
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [regen, setRegen] = useState<Regen | null>(null);
  const stopRegen = useRef(false);
  const [download, setDownload] = useState<Download | null>(null);
  const stopDownload = useRef<AbortController | null>(null);
  // Leaving the page stops a zip in progress and throws the unfinished file away.
  useEffect(() => () => stopDownload.current?.abort(), []);
  // A confirmation fades after a few seconds; a failure stays until dismissed or the next action.
  useEffect(() => {
    if (!notice?.ok) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  // Ignore selections for rows that have since left the list.
  const ids = selected.filter((id) => items.some((i) => i.id === id));
  const all = items.length > 0 && ids.length === items.length;
  const some = ids.length > 0 && !all;
  const toggleAll = () => setSelected(all ? [] : items.map((i) => i.id));
  const toggle = (id: string) => setSelected(ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]);

  /** Runs a bulk action, then says what it did (`done`) or that it failed. */
  const run = (action: () => Promise<void>, done?: string) =>
    start(async () => {
      setNotice(null);
      try {
        await action();
        if (done) setNotice({ ok: true, text: done });
      } catch {
        setNotice({ ok: false, text: "That didn't work. Try again." });
      }
    });
  const count = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;
  const collectionName = (id: string) => collections.find((c) => c.id === id)?.name ?? "the collection";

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

  // One file per request: a PDF can take most of a request's time limit on its own.
  const regenerate = async (target: ListItem[]) => {
    stopRegen.current = false;
    const failed: string[] = [];
    setRegen({ done: 0, total: target.length, failed, running: true });
    for (const [i, f] of target.entries()) {
      if (stopRegen.current) break;
      const result = await generateThumbnail(f.id).catch(() => ({ error: "failed" }));
      if (result.error) failed.push(f.title);
      setRegen({ done: i + 1, total: target.length, failed: [...failed], running: true });
    }
    setRegen((r) => r && { ...r, running: false });
  };
  /**
   * One file downloads as itself. Several are zipped straight to disk where the browser can (Chrome,
   * Edge); elsewhere they download one by one.
   */
  const downloadFiles = async (target: string[]) => {
    const zip = target.length > 1 && canSaveZip();
    let out: WritableStream<Uint8Array> | null = null;
    if (zip) {
      // The save dialog has to open straight from the click, before anything else is awaited.
      out = await chooseZipFile().catch(() => null);
      if (!out) return;
    }
    const controller = new AbortController();
    stopDownload.current = controller;
    const base: Download = { state: "running", zip, file: 0, total: target.length, bytes: 0, totalBytes: 0, skipped: [] };
    setDownload(base);
    try {
      const links = await downloadLinks(target);
      const totalBytes = links.reduce((sum, l) => sum + l.size, 0);
      setDownload({ ...base, total: links.length, totalBytes });
      if (!zip || !out) {
        await downloadEach(links, controller.signal);
        setDownload({ ...base, state: "done", file: links.length, total: links.length, totalBytes, bytes: totalBytes });
        return;
      }
      // Progress arrives per chunk; redraw only when the file or the whole percent changes.
      let shown = "";
      const { skipped } = await writeZip(
        links,
        out,
        ({ file, bytes }) => {
          const key = `${file}:${Math.floor((bytes / Math.max(1, totalBytes)) * 100)}`;
          if (key === shown) return;
          shown = key;
          setDownload((d) => d && { ...d, file, bytes });
        },
        controller.signal,
      );
      setDownload((d) => d && { ...d, state: "done", file: links.length, bytes: totalBytes, skipped });
    } catch (e) {
      console.error("Download failed", e);
      // Closes the save dialog's file without keeping it, if the zip never started.
      await out?.abort().catch(() => {});
      setDownload((d) => d && { ...d, state: controller.signal.aborted ? "stopped" : "failed" });
    } finally {
      stopDownload.current = null;
    }
  };
  const downloading = download?.state === "running";

  const thumbable = items.filter((i) => ids.includes(i.id) && i.canThumbnail);

  if (items.length === 0 && undo.length === 0) return null;

  return (
    <div className="space-y-3">
      {undo.length > 0 && (
        <div role="status" className="card flex items-center justify-between gap-3 px-4 py-2 text-sm">
          Moved {undo.length} {undo.length === 1 ? "file" : "files"} to the trash.
          <button type="button" className="btn-secondary" disabled={pending} onClick={() => restore(undo)}>
            Undo
          </button>
        </div>
      )}

      {regen && (
        <div role="status" className="card flex flex-wrap items-center justify-between gap-3 px-4 py-2 text-sm">
          <span>
            {regen.running
              ? `Making thumbnails: ${regen.done} of ${regen.total}…`
              : `Made ${regen.done - regen.failed.length} of ${regen.total} thumbnails.`}
            {regen.failed.length > 0 && (
              <span className="text-danger" title={regen.failed.join("\n")}>
                {" "}
                {regen.failed.length} couldn&apos;t be made: {regen.failed.slice(0, 3).join(", ")}
                {regen.failed.length > 3 && ` and ${regen.failed.length - 3} more`}.
              </span>
            )}
          </span>
          {regen.running ? (
            <button type="button" className="btn-secondary" onClick={() => (stopRegen.current = true)}>
              Stop after this one
            </button>
          ) : (
            <button type="button" className="btn-ghost" onClick={() => setRegen(null)}>
              Dismiss
            </button>
          )}
        </div>
      )}

      {download && (
        <div role="status" className="card flex flex-wrap items-center justify-between gap-3 px-4 py-2 text-sm">
          <span>
            {download.state === "running" &&
              (download.zip
                ? `Zipping file ${download.file} of ${download.total}: ${formatBytes(download.bytes)} of ${formatBytes(download.totalBytes)}…`
                : `Starting ${download.total} ${download.total === 1 ? "download" : "downloads"}…`)}
            {download.state === "done" &&
              (download.zip
                ? `Saved ${download.total - download.skipped.length} ${download.total - download.skipped.length === 1 ? "file" : "files"} in the zip.`
                : `Started ${download.total} ${download.total === 1 ? "download" : "downloads"}. If some are missing, allow this site to download several files.`)}
            {download.state === "stopped" && "Download stopped. Nothing was saved."}
            {download.state === "failed" && <span className="text-danger">The download failed partway, so nothing was saved. Try again.</span>}
            {download.skipped.length > 0 && (
              <span className="text-danger" title={download.skipped.join("\n")}>
                {" "}
                {download.skipped.length} couldn&apos;t be fetched and {download.skipped.length === 1 ? "isn't" : "aren't"} in it:{" "}
                {download.skipped.slice(0, 3).join(", ")}
                {download.skipped.length > 3 && ` and ${download.skipped.length - 3} more`}.
              </span>
            )}
          </span>
          {download.state === "running" ? (
            <button type="button" className="btn-secondary" onClick={() => stopDownload.current?.abort()}>
              Stop
            </button>
          ) : (
            <button type="button" className="btn-ghost" onClick={() => setDownload(null)}>
              Dismiss
            </button>
          )}
        </div>
      )}

      {view === "grid" ? (
        <>
          <label className="flex w-fit items-center gap-2 text-sm text-muted">
            <SelectBox checked={all} mixed={some} onChange={toggleAll} label="Select all files on this page" />
            Select all
          </label>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {items.map((f) => (
              <GridCard key={f.id} f={f} checked={ids.includes(f.id)} onToggle={() => toggle(f.id)} />
            ))}
          </ul>
        </>
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-subtle/50 text-left text-xs text-muted">
              <tr>
                <th scope="col" className="w-10 py-2 pl-4">
                  <SelectBox checked={all} mixed={some} onChange={toggleAll} label="Select all files on this page" />
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Name
                </th>
                <th scope="col" className="hidden w-28 py-2 pr-3 font-medium md:table-cell">
                  Type
                </th>
                <th scope="col" className="hidden w-24 py-2 pr-3 text-right font-medium sm:table-cell">
                  Size
                </th>
                <th scope="col" className="hidden w-32 py-2 pr-3 font-medium lg:table-cell">
                  Added
                </th>
                {trash && (
                  <th scope="col" className="w-20 py-2 pr-4">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((f) => {
                const checked = ids.includes(f.id);
                return (
                  <tr key={f.id} className={checked ? "bg-accent/5" : "hover:bg-subtle/40"}>
                    <td className="py-2.5 pl-4 align-middle">
                      <SelectBox checked={checked} onChange={() => toggle(f.id)} label={`Select ${f.title}`} />
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <Link href={`/tycho/files/${f.id}`} tabIndex={-1} aria-hidden className="shrink-0">
                          <Thumb f={f} className="size-11 rounded-md" />
                        </Link>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Link href={`/tycho/files/${f.id}`} className="truncate font-medium hover:underline">
                              {f.title}
                            </Link>
                            {f.hidden && <HiddenBadge />}
                          </div>
                          <p className="truncate text-xs text-muted">
                            {f.originalFilename}
                            {/* Columns that drop off on narrow screens fold into this line. */}
                            <span className="sm:hidden"> · {f.size}</span>
                          </p>
                          {f.tags.length > 0 && (
                            <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted">
                              {f.tags.slice(0, ROW_TAGS).map((t) => (
                                <Link key={t.name} href={t.href} className="hover:text-fg">
                                  #{t.name}
                                </Link>
                              ))}
                              {f.tags.length > ROW_TAGS && (
                                <Link
                                  href={`/tycho/files/${f.id}`}
                                  title={f.tags.slice(ROW_TAGS).map((t) => `#${t.name}`).join(" ")}
                                  className="hover:text-fg"
                                >
                                  +{f.tags.length - ROW_TAGS} more
                                  <span className="sr-only"> tags on {f.title}</span>
                                </Link>
                              )}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="hidden py-2.5 pr-3 text-muted md:table-cell">
                      {f.type}
                      {f.dimensions && <span className="block text-xs">{f.dimensions}</span>}
                    </td>
                    <td className="hidden py-2.5 pr-3 text-right whitespace-nowrap text-muted tabular-nums sm:table-cell">{f.size}</td>
                    <td className="hidden py-2.5 pr-3 whitespace-nowrap text-muted lg:table-cell">{f.added}</td>
                    {/* Trashing goes through the selection bar; only the trash keeps a per-row action. */}
                    {trash && (
                      <td className="py-2.5 pr-4 text-right">
                        <button type="button" className="btn-ghost px-2.5 py-1.5" disabled={pending} onClick={() => restore([f.id])}>
                          Restore
                          <span className="sr-only"> {f.title}</span>
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Always rendered, so the notice is announced; it takes no space when there's no selection. */}
      <div className="sticky bottom-4 z-10 !mt-0">
        <div aria-live="polite" className="pointer-events-none absolute inset-x-0 bottom-full mb-2 flex justify-center">
          {notice && (
            <p
              className={`card pointer-events-auto flex items-center gap-3 px-3 py-2 text-sm shadow-lg ${notice.ok ? "" : "border-danger text-danger"}`}
            >
              <span>
                {notice.ok && (
                  <span aria-hidden className="mr-1.5 text-success">
                    ✓
                  </span>
                )}
                {notice.text}
              </span>
              <button type="button" className="btn-ghost px-2 py-0.5" aria-label="Dismiss" onClick={() => setNotice(null)}>
                ✕
              </button>
            </p>
          )}
        </div>
        {ids.length > 0 && (
          <div
            role="region"
            aria-label="Selected files"
            className="card mt-3 flex flex-wrap items-center gap-2 px-3 py-2 text-sm shadow-lg"
          >
            <span className="px-1 font-medium">
              {ids.length} selected
            </span>
            {pending && <span className="text-xs text-muted">Working…</span>}
            <button type="button" className="btn-ghost px-2.5 py-1.5" onClick={() => setSelected([])}>
              Clear
            </button>
            <span aria-hidden className="mx-1 h-6 w-px bg-border" />
            <button
              type="button"
              className="btn-secondary"
              disabled={downloading}
              title={ids.length > 1 && !canSaveZip() ? "This browser can't save a zip, so each file downloads on its own" : undefined}
              onClick={() => downloadFiles(ids)}
            >
              {ids.length > 1 && canSaveZip() ? "Download as zip" : "Download"}
            </button>
            {trash ? (
              <button type="button" className="btn-secondary" disabled={pending} onClick={() => restore(ids)}>
                Restore
              </button>
            ) : (
              <>
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const added = tags.join(", ");
                    run(async () => {
                      await addTags(ids, tags.join(","));
                      setTags([]);
                    }, `Added ${tags.length === 1 ? "tag" : "tags"} ${added} to ${count(ids.length)}`);
                  }}
                >
                  <label htmlFor="bulk-tags" className="sr-only">
                    Tags to add
                  </label>
                  <div className="w-48">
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
                      run(() => addToCollection(ids, target), `Added ${count(ids.length)} to ${collectionName(target)}`);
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
                  <button type="button" className="btn-secondary" disabled={pending} onClick={() => run(() => removeFromCollection(ids, collectionId), `Removed ${count(ids.length)} from ${collectionName(collectionId)}`)}>
                    Remove from collection
                  </button>
                )}
                <button type="button" className="btn-secondary" disabled={pending} onClick={() => run(async () => { await setHidden(ids, true); setSelected([]); }, `Hid ${count(ids.length)}`)}>
                  Hide
                </button>
                <button type="button" className="btn-secondary" disabled={pending} onClick={() => run(async () => { await setHidden(ids, false); setSelected([]); }, `Unhid ${count(ids.length)}`)}>
                  Unhide
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={pending || regen?.running || thumbable.length === 0}
                  title={thumbable.length < ids.length ? `${ids.length - thumbable.length} of these have no thumbnail type and are skipped` : undefined}
                  onClick={() => regenerate(thumbable)}
                >
                  {regen?.running ? `Making thumbnails ${regen.done}/${regen.total}…` : "Regenerate thumbnails"}
                </button>
                <button type="button" className="btn-danger ml-auto" disabled={pending} onClick={() => trashFiles(ids)}>
                  Move to trash
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SelectBox({ checked, mixed = false, onChange, label }: { checked: boolean; mixed?: boolean; onChange: () => void; label: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      className="size-4 cursor-pointer accent-[var(--accent)]"
      checked={checked}
      ref={(el) => {
        if (el) el.indeterminate = mixed;
      }}
      onChange={onChange}
    />
  );
}

function HiddenBadge() {
  return <span className="shrink-0 rounded border border-border px-1.5 text-[11px] font-medium text-muted">Hidden</span>;
}

/** The thumbnail, or the type label on a tile when there is none. */
function Thumb({ f, className, fit = "cover" }: { f: ListItem; className: string; fit?: "cover" | "contain" }) {
  return f.thumbUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- presigned S3 URL, already a thumbnail
    <img src={f.thumbUrl} alt="" loading="lazy" className={`bg-subtle ${fit === "contain" ? "object-contain" : "object-cover"} ${className}`} />
  ) : (
    <span className={`flex items-center justify-center bg-subtle text-xs font-semibold text-muted ${className}`}>{f.type}</span>
  );
}

function GridCard({ f, checked, onToggle }: { f: ListItem; checked: boolean; onToggle: () => void }) {
  return (
    <li className="group relative min-w-0">
      <Link
        href={`/tycho/files/${f.id}`}
        tabIndex={-1}
        aria-hidden
        className={`block overflow-hidden rounded-lg border bg-subtle transition ${
          checked ? "border-accent ring-2 ring-accent" : "border-border group-hover:border-muted/60"
        }`}
      >
        <Thumb f={f} fit="contain" className="aspect-square w-full" />
      </Link>
      {/* Always visible, not only on hover: the checkbox is how bulk actions start. */}
      <span className="absolute top-2 left-2 flex size-7 items-center justify-center rounded-md bg-card/90 shadow-sm">
        <SelectBox checked={checked} onChange={onToggle} label={`Select ${f.title}`} />
      </span>
      {f.hidden && (
        <span className="absolute top-2 right-2 rounded-md bg-card/90 px-1.5 py-0.5 text-[11px] font-medium text-muted shadow-sm">Hidden</span>
      )}
      <Link href={`/tycho/files/${f.id}`} className="mt-2 block truncate text-sm font-medium hover:underline">
        {f.title}
      </Link>
      <p className="truncate text-xs text-muted">
        {f.type} · {f.size}
      </p>
    </li>
  );
}
