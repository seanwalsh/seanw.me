import sharp from "sharp";
import { exifMetadata } from "@/features/files/lib/image";
import { coverThumbnails } from "@/features/files/lib/thumbs";
import type { ZipSource } from "@/features/files/lib/zip";

/** Where a file's bytes come from: memory for small files, S3 range requests for big ones. */
type Source = ZipSource;

export type RawInfo = {
  thumbs: { thumbSm: Buffer; thumbMd: Buffer } | null;
  width: number | null;
  height: number | null;
  takenAt: string | null;
  metadata: Record<string, string | number>;
};

const MAX_PREVIEW_BYTES = 40 * 1024 * 1024;
/** EXIF sits in the first IFDs, near the start of the file. */
const EXIF_HEAD_BYTES = 1024 * 1024;
const MAX_IFDS = 32;

type Preview = { offset: number; length: number };

/**
 * The JPEG previews a TIFF-based raw file carries (NEF, and also CR2, ARW, DNG, PEF), and its
 * orientation. Cameras store a full-size JPEG next to the sensor data; decoding the sensor data
 * itself would need a raw converter, so the preview is used instead.
 */
async function findPreviews(source: Source): Promise<{ previews: Preview[]; orientation: number; full: { width: number; height: number } | null }> {
  const header = await source.read(0, 7);
  const order = header.toString("latin1", 0, 2);
  if ((order !== "II" && order !== "MM") || (header.readUInt16LE(2) !== 42 && header.readUInt16BE(2) !== 42)) {
    throw new Error("Not a TIFF-based raw file");
  }
  const le = order === "II";
  const u16 = (b: Buffer, at: number) => (le ? b.readUInt16LE(at) : b.readUInt16BE(at));
  const u32 = (b: Buffer, at: number) => (le ? b.readUInt32LE(at) : b.readUInt32BE(at));

  const previews: Preview[] = [];
  let orientation = 1;
  // The sensor data's size, as stored (before turning for orientation).
  let full: { width: number; height: number } | null = null;
  const seen = new Set<number>();
  const queue: { offset: number; top: boolean }[] = [{ offset: u32(header, 4), top: true }];

  while (queue.length && seen.size < MAX_IFDS) {
    const { offset, top } = queue.shift()!;
    if (!offset || offset + 2 > source.size || seen.has(offset)) continue;
    seen.add(offset);
    const count = u16(await source.read(offset, offset + 1), 0);
    if (count > 1000) continue;
    const ifd = await source.read(offset + 2, offset + 2 + count * 12 + 3);

    const tags = new Map<number, number[]>();
    for (let i = 0; i < count; i++) {
      const at = i * 12;
      const tag = u16(ifd, at);
      const type = u16(ifd, at + 2);
      const n = u32(ifd, at + 4);
      const size = type === 3 ? 2 : type === 4 || type === 13 ? 4 : 0;
      if (!size || n === 0 || n > 64) continue; // only the SHORT/LONG/IFD values needed here
      const inline = n * size <= 4;
      const data = inline ? ifd.subarray(at + 8, at + 12) : await source.read(u32(ifd, at + 8), u32(ifd, at + 8) + n * size - 1);
      const values = Array.from({ length: n }, (_, k) => (size === 2 ? u16(data, k * 2) : u32(data, k * 4)));
      tags.set(tag, values);
    }

    if (top && seen.size === 1 && tags.get(0x0112)) orientation = tags.get(0x0112)![0];
    // JPEGInterchangeFormat and its length: how NEF and CR2 store their previews.
    const jpeg = tags.get(0x0201)?.[0];
    const jpegLength = tags.get(0x0202)?.[0];
    if (jpeg && jpegLength) previews.push({ offset: jpeg, length: jpegLength });
    // A reduced-resolution image (NewSubfileType 1) stored as one JPEG strip: how DNG stores them.
    const compression = tags.get(0x0103)?.[0];
    const strips = tags.get(0x0111);
    const stripLengths = tags.get(0x0117);
    if ((compression === 6 || compression === 7) && tags.get(0x00fe)?.[0] === 1 && strips?.length === 1 && stripLengths?.length === 1) {
      previews.push({ offset: strips[0], length: stripLengths[0] });
    }

    // The full-resolution image (NewSubfileType 0): its size is the photo's, give or take a few edge pixels.
    const width = tags.get(0x0100)?.[0];
    const height = tags.get(0x0101)?.[0];
    if ((tags.get(0x00fe)?.[0] ?? 0) === 0 && width && height && width * height > (full ? full.width * full.height : 0)) full = { width, height };

    for (const sub of tags.get(0x014a) ?? []) queue.push({ offset: sub, top: false }); // SubIFDs
    const next = u32(ifd, count * 12);
    if (next) queue.push({ offset: next, top });
  }

  const usable = previews.filter((p) => p.length > 1000 && p.length <= MAX_PREVIEW_BYTES && p.offset + p.length <= source.size);
  return { previews: usable.sort((a, b) => b.length - a.length), orientation, full };
}

/** Turns the preview the way the camera was held: previews are stored as the sensor saw them. */
async function orient(jpeg: Buffer, orientation: number): Promise<Buffer> {
  const turn = { 3: 180, 6: 90, 8: 270 }[orientation];
  // Drop any orientation the preview carries itself, so it isn't applied twice.
  return turn ? sharp(jpeg, { failOn: "none" }).rotate(turn).jpeg({ quality: 92 }).toBuffer() : jpeg;
}

/** A raw photo's thumbnail (from its embedded preview), size, capture time and EXIF. */
export async function processRaw(source: Source): Promise<RawInfo> {
  const head = await source.read(0, Math.min(source.size, EXIF_HEAD_BYTES) - 1);
  const metadata = await exifMetadata(head).catch(() => ({}) as Record<string, string | number>);
  const takenAt = typeof metadata.DateTimeOriginal === "string" ? metadata.DateTimeOriginal : null;

  const { previews, orientation, full } = await findPreviews(source);
  for (const preview of previews.slice(0, 3)) {
    const bytes = await source.read(preview.offset, preview.offset + preview.length - 1);
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) continue; // not a JPEG
    try {
      const upright = await orient(bytes, orientation);
      const meta = await sharp(upright, { failOn: "none" }).metadata();
      const thumbs = await coverThumbnails(upright);
      let width = meta.width ?? null;
      let height = meta.height ?? null;
      // Sony's ARW keeps only a small preview (1616 × 1080 for a 24-megapixel photo), so its size would
      // be wrong: use the sensor data's instead. A full-size preview (NEF) keeps its own, exact size.
      if (full && width && height && Math.max(full.width, full.height) > 1.1 * Math.max(width, height)) {
        const turned = orientation === 6 || orientation === 8;
        width = turned ? full.height : full.width;
        height = turned ? full.width : full.height;
      }
      return { thumbs, width, height, takenAt, metadata };
    } catch {
      // a JPEG sharp can't decode (lossless JPEG sensor data): try the next one
    }
  }
  return { thumbs: null, width: null, height: null, takenAt, metadata };
}
