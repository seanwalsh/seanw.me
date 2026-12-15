import { PassThrough } from "node:stream";
import yauzl from "yauzl";
import { getRange } from "@/features/files/lib/s3";

/** Where a zip's bytes come from: memory for small files, S3 range requests for big ones. */
export type ZipSource = { size: number; read: (start: number, endInclusive: number) => Promise<Buffer> };

export const bufferSource = (data: Buffer): ZipSource => ({
  size: data.length,
  read: async (start, end) => data.subarray(start, end + 1),
});

const BLOCK = 256 * 1024;
const KEEP_BLOCKS = 16;

/**
 * yauzl reads a zip's directory a few dozen bytes at a time, which would be thousands of S3 requests.
 * Reads smaller than a block are served from whole blocks, fetched once. Larger reads go straight through.
 */
function blockCached(size: number, fetch: ZipSource["read"]): ZipSource["read"] {
  const blocks = new Map<number, Promise<Buffer>>();
  const block = (n: number) => {
    let hit = blocks.get(n);
    if (!hit) {
      hit = fetch(n * BLOCK, Math.min(size, (n + 1) * BLOCK) - 1);
      hit.catch(() => blocks.delete(n)); // don't keep a failure
      blocks.set(n, hit);
      if (blocks.size > KEEP_BLOCKS) blocks.delete(blocks.keys().next().value!);
    }
    return hit;
  };
  return async (start, end) => {
    if (end - start + 1 >= BLOCK) return fetch(start, end);
    const first = Math.floor(start / BLOCK);
    const last = Math.floor(end / BLOCK);
    const parts = await Promise.all(Array.from({ length: last - first + 1 }, (_, i) => block(first + i)));
    return Buffer.concat(parts).subarray(start - first * BLOCK, end - first * BLOCK + 1);
  };
}

export const s3Source = (key: string, size: number): ZipSource => ({
  size,
  read: blockCached(size, (start, end) => getRange(key, start, end)),
});

class SourceReader extends yauzl.RandomAccessReader {
  constructor(private source: ZipSource) {
    super();
  }
  _readStreamForRange(start: number, end: number) {
    const stream = new PassThrough();
    this.source.read(start, end - 1).then(
      (bytes) => stream.end(bytes),
      (error) => stream.destroy(error),
    );
    return stream;
  }
}

export type OpenZip = {
  entries: yauzl.Entry[];
  /** The whole entry, or null if it is larger than `maxBytes`. */
  read: (entry: yauzl.Entry, maxBytes: number) => Promise<Buffer | null>;
  close: () => void;
};

/** Lists a zip's entries by reading only its central directory. Nothing else is fetched until `read`. */
export function openZip(source: ZipSource): Promise<OpenZip> {
  return new Promise((resolve, reject) => {
    yauzl.fromRandomAccessReader(new SourceReader(source), source.size, { lazyEntries: true, autoClose: false }, (err, zip) => {
      if (err || !zip) return reject(err ?? new Error("Not a zip"));
      const entries: yauzl.Entry[] = [];
      zip.on("error", reject);
      zip.on("entry", (entry: yauzl.Entry) => {
        entries.push(entry);
        zip.readEntry();
      });
      zip.on("end", () =>
        resolve({
          entries,
          close: () => zip.close(),
          read: (entry, maxBytes) =>
            new Promise((done, fail) => {
              if (entry.uncompressedSize > maxBytes) return done(null);
              zip.openReadStream(entry, (e, stream) => {
                if (e || !stream) return fail(e ?? new Error("Can't read entry"));
                const chunks: Buffer[] = [];
                stream.on("data", (c: Buffer) => chunks.push(c));
                stream.on("error", fail);
                stream.on("end", () => done(Buffer.concat(chunks)));
              });
            }),
        }),
      );
      zip.readEntry();
    });
  });
}
