// Browser-side batch download.
import { makeZip } from "client-zip";
import type { DownloadLink } from "@/features/files/lib/actions";

type Writable = WritableStream<Uint8Array>;
type SavePicker = (options: {
  suggestedName: string;
  types?: { description: string; accept: Record<string, string[]> }[];
}) => Promise<{ createWritable: () => Promise<Writable> }>;

const picker = () => (globalThis as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;

/** Whether a zip can be streamed straight to disk (Chrome and Edge). Elsewhere files download one by one. */
export const canSaveZip = () => typeof picker() === "function";

/**
 * Local date and time to the second, as 2026-12-29-17-45-12, so zips saved on the same day don't
 * overwrite each other. Hyphens, not colons: macOS and Windows don't allow colons in file names.
 */
function stamp(d: Date) {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`;
}

/**
 * Asks where to save the zip. Must run straight from the click, before anything is awaited, or the
 * browser refuses. Null if the person cancelled.
 */
export async function chooseZipFile(): Promise<Writable | null> {
  try {
    const handle = await picker()!({
      suggestedName: `files-${stamp(new Date())}.zip`,
      types: [{ description: "Zip archive", accept: { "application/zip": [".zip"] } }],
    });
    return await handle.createWritable();
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return null;
    throw e;
  }
}

/** "a.pdf", "a.pdf" → "a.pdf", "a (2).pdf": a zip can't hold two entries of the same name. */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const clean = name.replace(/[\\/]/g, "-") || "file";
    let candidate = clean;
    const dot = clean.lastIndexOf(".");
    const [stem, ext] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ""];
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${stem} (${n})${ext}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

export type ZipProgress = { file: number; bytes: number };

/**
 * Streams the files into a zip written to `out`. Files are fetched one at a time, so nothing large is
 * held in memory. A file that can't be fetched is left out and returned; anything else stops the zip.
 * Aborting discards the half-written file.
 */
export async function writeZip(
  links: DownloadLink[],
  out: Writable,
  onProgress: (p: ZipProgress) => void,
  signal: AbortSignal,
): Promise<{ skipped: string[] }> {
  const names = uniqueNames(links.map((l) => l.filename));
  const skipped: string[] = [];
  let bytes = 0;

  async function* entries() {
    for (const [i, link] of links.entries()) {
      signal.throwIfAborted();
      onProgress({ file: i + 1, bytes });
      const res = await fetch(link.url, { signal }).catch((e) => {
        if (signal.aborted) throw e;
        return null;
      });
      if (!res?.ok || !res.body) {
        skipped.push(link.filename);
        continue;
      }
      const counted = res.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            bytes += chunk.length;
            onProgress({ file: i + 1, bytes });
            controller.enqueue(chunk);
          },
        }),
      );
      yield { input: counted, name: names[i], lastModified: new Date(link.lastModified), size: link.size };
    }
  }

  // pipeTo aborts the writable on failure or abort, which throws away the unfinished file.
  await makeZip(entries()).pipeTo(out, { signal });
  return { skipped };
}

/** Downloads each file on its own. The browser may ask once whether to allow several downloads. */
export async function downloadEach(links: DownloadLink[], signal?: AbortSignal) {
  for (const [i, link] of links.entries()) {
    if (signal?.aborted) return;
    const a = document.createElement("a");
    a.href = link.url;
    a.rel = "noreferrer";
    document.body.append(a);
    a.click();
    a.remove();
    // Browsers drop downloads started too close together.
    if (i < links.length - 1) await new Promise((r) => setTimeout(r, 400));
  }
}
