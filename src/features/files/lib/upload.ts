// Browser-side upload helpers.
import { createSHA256 } from "hash-wasm";
import type { PrepareResult } from "@/features/files/lib/actions";
import { PART_BYTES } from "@/features/files/lib/shared";
import type { UploadRequest } from "@/features/files/lib/upload-route";

type Reply<T extends UploadRequest["op"]> = T extends "prepare"
  ? PrepareResult
  : T extends "part"
    ? { url: string }
    : T extends "finalize"
      ? { error?: string }
      : object;

/**
 * Calls the upload route. A plain fetch, not a server action: it survives the page navigating (using
 * the filters) and stops when `signal` aborts.
 */
export async function uploadApi<T extends UploadRequest["op"]>(
  request: Extract<UploadRequest, { op: T }>,
  signal?: AbortSignal,
): Promise<Reply<T>> {
  const res = await fetch("/tycho/api/upload", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
    cache: "no-store",
    redirect: "manual",
    signal,
  });
  // The session ran out: the middleware or the route answers with a redirect to sign-in.
  if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) throw new Error("you were signed out. Sign in again in another tab");
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  return res.json();
}

/** SHA-256 read in chunks, so a multi-gigabyte file is never held in memory. */
export async function sha256(file: Blob, onProgress: (fraction: number) => void, signal?: AbortSignal) {
  const hasher = await createSHA256();
  for (let at = 0; at < file.size; at += PART_BYTES) {
    signal?.throwIfAborted();
    hasher.update(new Uint8Array(await file.slice(at, at + PART_BYTES).arrayBuffer()));
    onProgress(Math.min(1, (at + PART_BYTES) / file.size));
  }
  return hasher.digest("hex");
}

/** PUTs the file in parts, a few at a time, retrying each part before giving up. */
export async function uploadParts(
  file: Blob,
  getUrl: (partNumber: number) => Promise<string>,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
) {
  const count = Math.ceil(file.size / PART_BYTES);
  let next = 0;
  let done = 0;
  let failed = false;

  async function send(index: number) {
    const body = file.slice(index * PART_BYTES, (index + 1) * PART_BYTES);
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(await getUrl(index + 1), { method: "PUT", body, signal });
        if (!res.ok) throw new Error(`Part rejected (${res.status})`);
        return;
      } catch (e) {
        if (attempt === 3 || signal?.aborted) throw e;
        await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
      }
    }
  }

  async function worker() {
    while (!failed && !signal?.aborted && next < count) {
      try {
        await send(next++);
      } catch (e) {
        failed = true;
        throw e;
      }
      onProgress(++done / count);
    }
  }

  // Wait for every worker to stop before reporting, so nothing is still uploading after a cancel.
  const results = await Promise.allSettled([worker(), worker(), worker()]);
  const rejected = results.find((r) => r.status === "rejected");
  if (rejected) throw rejected.reason;
  signal?.throwIfAborted();
}
