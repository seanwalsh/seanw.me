import { coverThumbnails } from "@/features/files/lib/thumbs";

type Thumbs = { thumbSm: Buffer; thumbMd: Buffer };
export type AdobeInfo = { thumbs: Thumbs | null; metadata: Record<string, string | number> };

/** How much of a large file is read for a preview: its start, where the preview usually is, and its end. */
export const HEAD_BYTES = 32 * 1024 * 1024;
export const TAIL_BYTES = 4 * 1024 * 1024;

/**
 * Photoshop's own small preview (image resource 1036, a JPEG) and the canvas size, from the header.
 * The full image isn't decoded: sharp can't read PSD layers.
 */
function photoshop(bytes: Buffer): { jpeg: Buffer | null; width: number; height: number } | null {
  if (bytes.length < 34 || bytes.toString("latin1", 0, 4) !== "8BPS") return null;
  const height = bytes.readUInt32BE(14);
  const width = bytes.readUInt32BE(18);
  let at = 26;
  at += 4 + bytes.readUInt32BE(at); // colour mode data
  const resourcesEnd = Math.min(bytes.length, at + 4 + bytes.readUInt32BE(at));
  at += 4;
  while (at + 12 <= resourcesEnd && bytes.toString("latin1", at, at + 4) === "8BIM") {
    const id = bytes.readUInt16BE(at + 4);
    const nameLength = bytes[at + 6];
    at += 6 + ((nameLength + 2) & ~1); // the Pascal name is padded to an even length
    if (at + 4 > resourcesEnd) break;
    const size = bytes.readUInt32BE(at);
    const data = at + 4;
    if (id === 1036 && size > 28 && data + size <= bytes.length && bytes.readUInt32BE(data) === 1) {
      return { jpeg: bytes.subarray(data + 28, data + size), width, height };
    }
    at = data + ((size + 1) & ~1);
  }
  return { jpeg: null, width, height };
}

/** The base64 JPEG thumbnails Adobe apps put in a file's XMP (InDesign, Illustrator, EPS, Photoshop). */
function xmpThumbnails(bytes: Buffer): Buffer[] {
  const text = bytes.toString("latin1");
  const found = [
    ...text.matchAll(/<xmpGImg:image>([\s\S]*?)<\/xmpGImg:image>/g),
    ...text.matchAll(/xmpGImg:image="([^"]*)"/g),
  ].map((m) => Buffer.from(m[1].replace(/&#xA;|&#10;|\s/gi, ""), "base64"));
  return found.filter((b) => b.length > 100).sort((a, b) => b.length - a.length);
}

/**
 * The preview saved inside a Photoshop, InDesign, Illustrator or EPS file. `parts` is the whole file,
 * or for a large one its start and end. Illustrator files are usually PDFs too, which is tried first.
 */
export async function processAdobe(parts: Buffer[]): Promise<AdobeInfo> {
  const metadata: Record<string, string | number> = {};
  const candidates: Buffer[] = [];
  const psd = photoshop(parts[0]);
  if (psd) {
    if (psd.width && psd.height) metadata.Dimensions = `${psd.width} × ${psd.height}`;
    if (psd.jpeg) candidates.push(psd.jpeg);
  }
  for (const part of parts) candidates.push(...xmpThumbnails(part));

  for (const image of candidates.slice(0, 4)) {
    try {
      return { thumbs: await coverThumbnails(image), metadata };
    } catch {
      // not a readable image: try the next one
    }
  }
  return { thumbs: null, metadata };
}
