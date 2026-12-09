"use client";

import { useEffect, useRef, useState } from "react";
import { TagInput } from "@/components/files/tag-input";
import { cancelUpload, finalizeUpload, getPartUrl, prepareUpload } from "@/app/tycho/(admin)/files/actions";
import { ACCEPT, formatBytes, titleFromFilename, uploadProblem, type Collection } from "@/lib/files/shared";
import { sha256, uploadParts } from "@/lib/files/upload";

type Status = "ready" | "uploading" | "done" | "duplicate" | "error";
type Item = { key: number; file: File; status: Status; error?: string; progress?: string };

const LABELS: Record<Status, string> = {
  ready: "Ready",
  uploading: "Uploading…",
  done: "Added",
  duplicate: "Already in library",
  error: "Failed",
};

type Props = { collections: Collection[]; collectionId?: string; allTags: string[] };

export function Uploader({ collections, collectionId, allTags }: Props) {
  const [items, setItems] = useState<Item[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string[]>(collectionId ? [collectionId] : []);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const nextKey = useRef(0);

  const add = (files: FileList | null) => {
    const added = Array.from(files ?? []).map((file): Item => {
      const error = uploadProblem(file.name, file.size) ?? undefined;
      return { key: nextKey.current++, file, status: error ? "error" : "ready", error };
    });
    // Drop finished rows when a new batch starts.
    setItems((prev) => [...prev.filter((i) => i.status === "ready" || i.status === "uploading"), ...added]);
  };

  const update = (key: number, patch: Partial<Item>) =>
    setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  async function uploadOne({ key, file }: Item) {
    update(key, { status: "uploading" });
    const percent = (label: string) => (fraction: number) =>
      update(key, { progress: `${label} ${Math.round(fraction * 100)}%` });
    try {
      const info = { hash: await sha256(file, percent("Reading")), filename: file.name, size: file.size };
      const batch = { tags: tags.join(","), collectionIds: chosen };
      const prepared = await prepareUpload(info, batch);
      if (prepared.status === "error") return update(key, { status: "error", error: prepared.error });
      if (prepared.status === "duplicate") return update(key, { status: "duplicate" });

      let uploadId: string | undefined;
      if (prepared.status === "multipart") {
        uploadId = prepared.uploadId;
        try {
          await uploadParts(file, (part) => getPartUrl(info, prepared.uploadId, part), percent("Uploading"));
        } catch (e) {
          await cancelUpload(info, prepared.uploadId);
          throw e;
        }
      } else {
        const put = await fetch(prepared.url, { method: "PUT", body: file, headers: { "Content-Type": prepared.contentType } });
        if (!put.ok) return update(key, { status: "error", error: `Storage rejected the upload (${put.status})` });
      }

      update(key, { progress: "Processing…" });
      const { error } = await finalizeUpload(info, batch, uploadId);
      update(key, error ? { status: "error", error } : { status: "done" });
    } catch {
      update(key, { status: "error", error: "Network problem. Add the file again to retry." });
    }
  }

  // Batch settings never carry over to the next batch.
  const clearSettings = () => {
    setTags([]);
    setChosen([]);
  };

  async function uploadAll() {
    setBusy(true);
    for (const item of items.filter((i) => i.status === "ready")) await uploadOne(item);
    clearSettings();
    setBusy(false);
  }

  // Leaving the page abandons the upload, so ask first.
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  const ready = items.filter((i) => i.status === "ready").length;

  return (
    <section aria-label="Upload files" className="space-y-3">
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!busy) add(e.dataTransfer.files);
        }}
        className={`card block cursor-pointer border-2 border-dashed p-8 text-center text-sm focus-within:border-accent ${over ? "border-accent bg-accent/10" : ""}`}
      >
        <span className="font-medium">Drop files here, or click to choose</span>
        <span className="mt-1 block text-xs text-muted">Images up to 50 MB. PDFs, ebooks, audio, video and archives up to 5 GB.</span>
        <input
          type="file"
          multiple
          accept={ACCEPT}
          disabled={busy}
          className="sr-only"
          onChange={(e) => {
            add(e.target.files);
            e.target.value = "";
          }}
        />
      </label>

      {items.length > 0 && (
        <div className="card space-y-4 p-4">
          <ul className="divide-y divide-border text-sm" aria-live="polite">
            {items.map((i) => (
              <li key={i.key} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1 truncate">
                  {titleFromFilename(i.file.name)} <span className="text-xs text-muted">{i.file.name}</span>
                </span>
                <span className="text-xs text-muted">{formatBytes(i.file.size)}</span>
                <span className={`text-xs ${i.status === "error" ? "text-danger" : i.status === "done" ? "text-success" : "text-muted"}`}>
                  {i.error ?? (i.status === "uploading" && i.progress ? i.progress : LABELS[i.status])}
                </span>
                {!busy && (
                  <button
                    type="button"
                    className="btn-ghost px-2 py-1"
                    aria-label={`Remove ${i.file.name} from this list`}
                    onClick={() => {
                      const rest = items.filter((p) => p.key !== i.key);
                      setItems(rest);
                      if (!rest.length) clearSettings();
                    }}
                  >
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-56 flex-1">
              <label htmlFor="batch-tags" className="label">
                Tags for this batch
              </label>
              <TagInput id="batch-tags" value={tags} onChange={setTags} suggestions={allTags} disabled={busy} />
            </div>
            {collections.length > 0 && (
              <fieldset className="w-full" disabled={busy}>
                <legend className="label">Collections</legend>
                <div className="flex max-h-32 flex-wrap gap-x-4 gap-y-2 overflow-y-auto text-sm">
                  {collections.map((c) => (
                    <label key={c.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={chosen.includes(c.id)}
                        onChange={(e) => setChosen(e.target.checked ? [...chosen, c.id] : chosen.filter((id) => id !== c.id))}
                      />
                      {c.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <button type="button" className="btn-primary" disabled={busy || ready === 0} onClick={uploadAll}>
              {busy ? "Uploading…" : `Upload ${ready} ${ready === 1 ? "file" : "files"}`}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
