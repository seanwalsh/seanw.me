import exifr from "exifr";
import sharp from "sharp";

const MIME_BY_FORMAT: Record<string, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  tiff: "image/tiff",
  svg: "image/svg+xml",
  heif: "image/avif", // sharp reports AVIF as heif + av1
};

const EXIF_FIELDS = [
  "Make", "Model", "LensModel", "FNumber", "ExposureTime", "ISO", "FocalLength",
  "DateTimeOriginal", "Software", "Artist", "Copyright", "ImageDescription",
];

export type ProcessedImage = {
  mimeType: string;
  width: number;
  height: number;
  takenAt: string | null;
  metadata: Record<string, string | number | boolean>;
  thumbSm: Buffer; // 160px square, for list rows
  thumbMd: Buffer; // fits within 800px, for previews
};

/** The EXIF facts worth keeping, cleaned for Postgres. Also used for raw photos. */
export async function exifMetadata(data: Buffer): Promise<Record<string, string | number>> {
  const exif: Record<string, unknown> =
    (await exifr.parse(data, { tiff: true, exif: true, gps: true }).catch(() => null)) ?? {};
  const metadata: Record<string, string | number> = {};
  for (const key of [...EXIF_FIELDS, "latitude", "longitude"]) {
    const v = exif[key];
    if (v instanceof Date) {
      if (!Number.isNaN(v.getTime())) metadata[key] = v.toISOString();
    } else if (typeof v === "string") {
      const clean = v.replace(/\0/g, "").trim().slice(0, 500); // Postgres rejects NUL
      if (clean) metadata[key] = clean;
    } else if (typeof v === "number" && Number.isFinite(v)) {
      metadata[key] = v;
    }
  }
  return metadata;
}

/** Reads an image's real type, dimensions and EXIF, and makes both thumbnails. */
export async function processImage(data: Buffer): Promise<ProcessedImage> {
  const meta = await sharp(data).metadata();
  const mimeType = MIME_BY_FORMAT[meta.format ?? ""];
  if (!mimeType || (meta.format === "heif" && meta.compression !== "av1") || !meta.width || !meta.height) {
    throw new Error("Not a supported image");
  }

  // EXIF orientations 5–8 are rotated a quarter turn, so the displayed size is swapped.
  const turned = (meta.orientation ?? 1) >= 5;
  const height = meta.pageHeight ?? meta.height;

  const metadata: ProcessedImage["metadata"] = await exifMetadata(data);
  if (meta.space) metadata.ColorSpace = meta.space;
  if (meta.density) metadata.DPI = meta.density;
  if ((meta.format === "gif" || meta.format === "webp") && (meta.pages ?? 1) > 1) metadata.Animated = true;

  // SVG is rasterised at whatever density makes the preview sharp, however small the drawing.
  const density =
    meta.format === "svg" ? Math.min(2400, Math.max(1, (72 * 800) / Math.max(meta.width, height))) : undefined;
  const base = () => sharp(data, { density }).rotate(); // apply EXIF orientation
  const [thumbSm, thumbMd] = await Promise.all([
    base().resize(160, 160, { fit: "cover" }).webp({ quality: 75 }).toBuffer(),
    base().resize(800, 800, { fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer(),
  ]);

  return {
    mimeType,
    width: turned ? height : meta.width,
    height: turned ? meta.width : height,
    takenAt: typeof metadata.DateTimeOriginal === "string" ? metadata.DateTimeOriginal : null,
    metadata,
    thumbSm,
    thumbMd,
  };
}
