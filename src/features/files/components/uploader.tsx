"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ConfirmAction } from "@/components/primitives/confirm-action";
import { TagInput } from "@/features/files/components/tag-input";
import { ACCEPT, formatBytes, titleFromFilename, uploadProblem, type Collection } from "@/features/files/lib/shared";
import { sha256, uploadApi, uploadParts } from "@/features/files/lib/upload";

type Status = "ready" | "uploading" | "done" | "duplicate" | "error" | "stopped";
// `retryable` marks a failure that clicking Upload again can fix. Rejected files (wrong type, too big) can't be.
type Item = { key: number; file: File; status: Status; error?: string; progress?: string; retryable?: boolean };

const LABELS: Record<Status, string> = {
  ready: "Ready",
  uploading: "Uploading…",
  done: "Added",
  duplicate: "Already in library",
  error: "Failed",
  stopped: "Stopped",
};

type Props = { collections: Collection[]; collectionId?: string; allTags: string[] };

export function Uploader({ collections, collectionId, allTags }: Props) {
  const [items, setItems] = useState<Item[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [hide, setHide] = useState(false);
  const [chosen, setChosen] = useState<string[]>(collectionId ? [collectionId] : []);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pausing, setPausing] = useState(false);
  const nextKey = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const pause = useRef(false);
  const router = useRouter();

  // Filtering to another collection makes it the default for the next batch, unless one is waiting.
  useEffect(() => {
    if (busy || items.some(waiting)) return;
    setChosen(collectionId ? [collectionId] : []);
  }, [collectionId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving for another page stops the upload, rather than carrying on with nothing to show it.
  useEffect(() => () => abort.current?.abort(), []);

  const add = (files: FileList | null) => {
    const added = Array.from(files ?? []).map((file): Item => {
      const error = uploadProblem(file.name, file.size) ?? undefined;
      return { key: nextKey.current++, file, status: error ? "error" : "ready", error };
    });
    // Finished rows go when a new batch starts. Waiting and retryable rows stay.
    setItems((prev) => [...prev.filter((i) => i.status === "ready" || i.status === "uploading" || i.retryable), ...added]);
  };

  const update = (key: number, patch: Partial<Item>) =>
    setItems((prev) => {
      const next = prev.map((i) => (i.key === key ? { ...i, ...patch } : i));
      if (patch.status !== "done" && patch.status !== "duplicate") return next;
      // A file that's finished, uploaded or already in the library, drops to the bottom so what's left stays at the top.
      return [...next.filter((i) => i.key !== key), ...next.filter((i) => i.key === key)];
    });

  /** Returns whether the file made it in. A failure stays in the list so Upload can retry it. */
  async function uploadOne({ key, file }: Item, signal: AbortSignal): Promise<boolean> {
    const fail = (error: string) => {
      update(key, { status: "error", error, retryable: true });
      return false;
    };
    // What was happening when something threw, so the row can say where it went wrong.
    let stage = "reading the file";
    update(key, { status: "uploading", error: undefined, retryable: false });
    const percent = (label: string) => (fraction: number) =>
      update(key, { progress: `${label} ${Math.round(fraction * 100)}%` });
    try {
      const info = { hash: await sha256(file, percent("Reading"), signal), filename: file.name, size: file.size };
      const batch = { tags: tags.join(","), collectionIds: chosen, hidden: hide };
      stage = "starting the upload";
      const prepared = await uploadApi({ op: "prepare", info, batch }, signal);
      if (prepared.status === "error") return fail(prepared.error);
      if (prepared.status === "duplicate") {
        update(key, { status: "duplicate" });
        router.refresh();
        return true;
      }

      stage = "sending it to storage";
      let uploadId: string | undefined;
      if (prepared.status === "multipart") {
        uploadId = prepared.uploadId;
        try {
          const partUrl = async (partNumber: number) =>
            (await uploadApi({ op: "part", info, uploadId: prepared.uploadId, partNumber }, signal)).url;
          await uploadParts(file, partUrl, percent("Uploading"), signal);
        } catch (e) {
          // Not tied to `signal`: after Stop this still has to reach the server.
          await uploadApi({ op: "cancel", info, uploadId: prepared.uploadId }).catch(() => {});
          throw e;
        }
      } else {
        const put = await fetch(prepared.url, { method: "PUT", body: file, headers: { "Content-Type": prepared.contentType }, signal });
        if (!put.ok) return fail(`Storage rejected the upload (${put.status})`);
      }

      stage = "recording it in the library";
      update(key, { progress: "Processing…" });
      // Not aborted by Stop: the file is already stored, so let it be recorded.
      const { error } = await uploadApi({ op: "finalize", info, batch, uploadId });
      if (error) return fail(error);
      update(key, { status: "done" });
      // The route doesn't refresh the page the way a server action does, so show the new file now.
      router.refresh();
      return true;
    } catch (e) {
      if (signal.aborted) {
        update(key, { status: "stopped", error: undefined, progress: undefined, retryable: true });
        return false;
      }
      console.error(`Upload of ${file.name} failed while ${stage}`, e);
      // "Failed to fetch" is all a browser says when a connection drops or a request is blocked.
      const reason = e instanceof Error && e.message ? e.message : "unknown error";
      return fail(`Failed while ${stage}: ${reason}. Click Upload to retry.`);
    }
  }

  // Batch settings never carry over to the next batch.
  const clearSettings = () => {
    setTags([]);
    setChosen([]);
    setHide(false);
  };

  const waiting = (i: Item) => i.status === "ready" || !!i.retryable;

  async function uploadAll() {
    const controller = new AbortController();
    abort.current = controller;
    pause.current = false;
    setBusy(true);
    // Anything that fails, stops or is held back keeps the batch's tags and collections for later.
    let complete = true;
    for (const item of items.filter(waiting)) {
      if (controller.signal.aborted || pause.current) {
        complete = false;
        break;
      }
      if (!(await uploadOne(item, controller.signal))) complete = false;
    }
    if (complete) clearSettings();
    abort.current = null;
    pause.current = false;
    setPausing(false);
    setBusy(false);
  }

  // Leaving the page abandons the upload, so ask first.
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  const ready = items.filter(waiting).length;
  const finished = items.filter((i) => i.status === "done" || i.status === "duplicate").length;
  // Everything not yet in the library: waiting, stopped, failed or rejected.
  const unfinished = items.length - finished;
  // Rounded down, so 100% means every file really is finished.
  const percentDone = items.length ? Math.floor((finished / items.length) * 100) : 0;
  const fresh = items.some((i) => i.status === "ready");
  const label = fresh ? "Upload" : items.some((i) => i.status === "stopped") ? "Resume" : "Retry";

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
        <span className="mt-1 block text-xs text-muted">Images up to 50 MB. PDFs, Office and Adobe files, ebooks, audio, video and archives up to 5 GB.</span>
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
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
          <ul className="card divide-y divide-border px-4 py-2 text-sm" aria-live="polite">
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
                      if (!rest.some(waiting)) clearSettings();
                    }}
                  >
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
          {/* The settings stay in view beside a long list: sticky under the admin header on wide screens, above the list on narrow ones. */}
          <div className="card order-first space-y-4 p-4 lg:sticky lg:top-20 lg:order-none lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
            <div className="space-y-2">
              <p className="flex items-baseline gap-2 text-sm font-medium">
                <span>
                  {items.length} {items.length === 1 ? "file" : "files"}
                  {finished > 0 && <span className="font-normal text-muted"> · {finished} finished</span>}
                </span>
                <span className="ml-auto text-xs font-normal tabular-nums text-muted">{percentDone}%</span>
              </p>
              <div
                role="progressbar"
                aria-label="Files finished"
                aria-valuemin={0}
                aria-valuemax={items.length}
                aria-valuenow={finished}
                aria-valuetext={`${finished} of ${items.length} finished`}
                className="h-2 overflow-hidden rounded-full bg-border"
              >
                <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${percentDone}%` }} />
              </div>
            </div>
            <div>
              <label htmlFor="batch-tags" className="label">
                Tags for this batch
              </label>
              <TagInput id="batch-tags" value={tags} onChange={setTags} suggestions={allTags} disabled={busy} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={hide} disabled={busy} onChange={(e) => setHide(e.target.checked)} />
              Hide these files
            </label>
            {collections.length > 0 && (
              <fieldset disabled={busy}>
                <legend className="label">Collections</legend>
                <div className="flex max-h-48 flex-col gap-2 overflow-y-auto text-sm">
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
            <div className="flex flex-col gap-2">
              <button type="button" className="btn-primary" disabled={busy || ready === 0} onClick={uploadAll}>
                {busy ? "Uploading…" : `${label} ${ready} ${ready === 1 ? "file" : "files"}`}
              </button>
              {busy && (
                <>
                  <button type="button" className="btn-secondary" disabled={pausing} onClick={() => { pause.current = true; setPausing(true); }}>
                    {pausing ? "Pausing after this file…" : "Pause after this file"}
                  </button>
                  <button type="button" className="btn-danger" onClick={() => abort.current?.abort()}>
                    Stop
                  </button>
                </>
              )}
              {!busy && unfinished > 0 && (
                <ConfirmAction
                  className="btn-secondary"
                  label={`Clear ${unfinished} not uploaded`}
                  confirmLabel={`Yes, remove ${unfinished} ${unfinished === 1 ? "file" : "files"} from the list`}
                  action={async () => {
                    // Only the list is cleared: nothing has reached the library, and nothing there is touched.
                    setItems((prev) => prev.filter((i) => i.status === "done" || i.status === "duplicate"));
                    clearSettings();
                  }}
                />
              )}
              {finished > 0 && (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy}
                  onClick={() => {
                    const rest = items.filter((i) => i.status !== "done" && i.status !== "duplicate");
                    setItems(rest);
                    if (!rest.some(waiting)) clearSettings();
                  }}
                >
                  Clear {finished} finished
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
