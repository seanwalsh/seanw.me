// Safe to import from both server and client code.

export const CATEGORIES = {
  image: "Images",
  raw: "Raw photos",
  document: "Documents",
  design: "Design files",
  ebook: "Ebooks",
  audio: "Audio",
  video: "Video",
  archive: "Archives",
} as const;
export type Category = keyof typeof CATEGORIES;
export type FileType = { mime: string; label: string; category: Category };

const type = (category: Category, label: string, mime: string): FileType => ({ category, label, mime });

// Keyed by extension: browsers often report no MIME type for ebooks and some media.
const BY_EXTENSION: Record<string, FileType> = {
  jpg: type("image", "JPEG", "image/jpeg"),
  jpeg: type("image", "JPEG", "image/jpeg"),
  png: type("image", "PNG", "image/png"),
  webp: type("image", "WebP", "image/webp"),
  gif: type("image", "GIF", "image/gif"),
  avif: type("image", "AVIF", "image/avif"),
  tif: type("image", "TIFF", "image/tiff"),
  tiff: type("image", "TIFF", "image/tiff"),
  svg: type("image", "SVG", "image/svg+xml"),
  // Raw photos get their thumbnail from the JPEG preview inside them (lib/raw.ts). Any TIFF-based
  // raw works the same way: CR2, ARW, DNG, PEF and others need only a line here.
  nef: type("raw", "Nikon NEF", "image/x-nikon-nef"),
  arw: type("raw", "Sony ARW", "image/x-sony-arw"),
  pdf: type("document", "PDF", "application/pdf"),
  docx: type("document", "Word", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
  dotx: type("document", "Word template", "application/vnd.openxmlformats-officedocument.wordprocessingml.template"),
  doc: type("document", "Word 97–2003", "application/msword"),
  xlsx: type("document", "Excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
  xltx: type("document", "Excel template", "application/vnd.openxmlformats-officedocument.spreadsheetml.template"),
  xls: type("document", "Excel 97–2003", "application/vnd.ms-excel"),
  pptx: type("document", "PowerPoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation"),
  ppsx: type("document", "PowerPoint show", "application/vnd.openxmlformats-officedocument.presentationml.slideshow"),
  potx: type("document", "PowerPoint template", "application/vnd.openxmlformats-officedocument.presentationml.template"),
  ppt: type("document", "PowerPoint 97–2003", "application/vnd.ms-powerpoint"),
  odt: type("document", "OpenDocument text", "application/vnd.oasis.opendocument.text"),
  ods: type("document", "OpenDocument spreadsheet", "application/vnd.oasis.opendocument.spreadsheet"),
  odp: type("document", "OpenDocument presentation", "application/vnd.oasis.opendocument.presentation"),
  pages: type("document", "Pages", "application/vnd.apple.pages"),
  numbers: type("document", "Numbers", "application/vnd.apple.numbers"),
  key: type("document", "Keynote", "application/vnd.apple.keynote"),
  rtf: type("document", "RTF", "application/rtf"),
  csv: type("document", "CSV", "text/csv"),
  psd: type("design", "Photoshop", "image/vnd.adobe.photoshop"),
  psb: type("design", "Photoshop (large)", "application/vnd.adobe.photoshop-large"),
  ai: type("design", "Illustrator", "application/illustrator"),
  eps: type("design", "EPS", "application/postscript"),
  indd: type("design", "InDesign", "application/x-indesign"),
  idml: type("design", "InDesign markup", "application/vnd.adobe.indesign-idml-package"),
  xd: type("design", "Adobe XD", "application/vnd.adobe.xd"),
  aep: type("design", "After Effects", "application/vnd.adobe.aftereffects.project"),
  prproj: type("design", "Premiere Pro", "application/vnd.adobe.premiere.project"),
  epub: type("ebook", "EPUB", "application/epub+zip"),
  mobi: type("ebook", "MOBI", "application/x-mobipocket-ebook"),
  azw: type("ebook", "AZW", "application/vnd.amazon.ebook"),
  azw3: type("ebook", "AZW3", "application/vnd.amazon.mobi8-ebook"),
  fb2: type("ebook", "FB2", "application/x-fictionbook+xml"),
  mp3: type("audio", "MP3", "audio/mpeg"),
  wav: type("audio", "WAV", "audio/wav"),
  m4a: type("audio", "M4A", "audio/mp4"),
  aac: type("audio", "AAC", "audio/aac"),
  flac: type("audio", "FLAC", "audio/flac"),
  ogg: type("audio", "OGG", "audio/ogg"),
  mp4: type("video", "MP4", "video/mp4"),
  m4v: type("video", "M4V", "video/x-m4v"),
  mov: type("video", "MOV", "video/quicktime"),
  avi: type("video", "AVI", "video/x-msvideo"),
  mkv: type("video", "MKV", "video/x-matroska"),
  webm: type("video", "WebM", "video/webm"),
  mpg: type("video", "MPEG", "video/mpeg"),
  mpeg: type("video", "MPEG", "video/mpeg"),
  wmv: type("video", "WMV", "video/x-ms-wmv"),
  "3gp": type("video", "3GP", "video/3gpp"),
  zip: type("archive", "ZIP", "application/zip"),
  rar: type("archive", "RAR", "application/vnd.rar"),
  "7z": type("archive", "7z", "application/x-7z-compressed"),
  tar: type("archive", "TAR", "application/x-tar"),
  gz: type("archive", "GZIP", "application/gzip"),
  tgz: type("archive", "GZIP", "application/gzip"),
  bz2: type("archive", "BZIP2", "application/x-bzip2"),
  xz: type("archive", "XZ", "application/x-xz"),
  cbz: type("archive", "CBZ (comic)", "application/vnd.comicbook+zip"),
  cbr: type("archive", "CBR (comic)", "application/vnd.comicbook-rar"),
  cb7: type("archive", "CB7 (comic)", "application/x-cb7"),
  cbt: type("archive", "CBT (comic)", "application/x-cbt"),
};

export const typeOfName = (filename: string): FileType | undefined => {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return Object.hasOwn(BY_EXTENSION, ext) ? BY_EXTENSION[ext] : undefined;
};

/** One entry per MIME type, for labels and filters. */
export const TYPES: FileType[] = [...new Map(Object.values(BY_EXTENSION).map((t) => [t.mime, t])).values()];
export const typeOfMime = (mime: string) => TYPES.find((t) => t.mime === mime);
export const isImage = (mime: string) => typeOfMime(mime)?.category === "image";

/** Archive types whose cover is pulled out of the zip. A `.cbr` that is really a zip works too. */
export const COVER_FROM_ZIP = {
  "application/epub+zip": "epub",
  "application/vnd.comicbook+zip": "cbz",
  "application/vnd.comicbook-rar": "cbz",
} as const;

/** Office formats that are zips, so a preview image and some facts can be read from them. */
export const OFFICE_ZIP = new Set([
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.template",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.template",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.presentationml.slideshow",
  "application/vnd.openxmlformats-officedocument.presentationml.template",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/vnd.oasis.opendocument.presentation",
  "application/vnd.apple.pages",
  "application/vnd.apple.numbers",
  "application/vnd.apple.keynote",
]);

/** Adobe formats with a preview saved inside them. Illustrator files are usually PDFs as well. */
export const ADOBE_PREVIEW = new Set([
  "image/vnd.adobe.photoshop",
  "application/vnd.adobe.photoshop-large",
  "application/illustrator",
  "application/postscript",
  "application/x-indesign",
]);

/**
 * Images always have thumbnails. Anything else with a cover records `_thumbnail`; keys starting with
 * `_` are bookkeeping, not shown. PDFs from before that flag existed have one if they record `Pages`,
 * unless `_thumbnail: false` says every page rendered blank.
 */
export const hasThumbnail = (file: Pick<FileRow, "mime_type" | "metadata">) =>
  isImage(file.mime_type) ||
  file.metadata._thumbnail === true ||
  (file.mime_type === "application/pdf" && file.metadata.Pages !== undefined && file.metadata._thumbnail !== false);

export const isVideo = (mime: string) => typeOfMime(mime)?.category === "video";
export const isRaw = (mime: string) => typeOfMime(mime)?.category === "raw";

/** Types we can make a thumbnail for: images, videos, PDFs, archives whose cover is in the zip, zipped office files and Adobe files. */
export const canHaveThumbnail = (mime: string) =>
  isImage(mime) || isVideo(mime) || isRaw(mime) || mime === "application/pdf" || mime in COVER_FROM_ZIP || OFFICE_ZIP.has(mime) || ADOBE_PREVIEW.has(mime);

export const ACCEPT = Object.keys(BY_EXTENSION).map((e) => `.${e}`).join(",");
/**
 * Up to this size the server downloads a file to verify it and make thumbnails. Larger files are
 * uploaded in parts and never loaded by the server, so images (which need processing) stop here.
 */
export const PROCESS_BYTES = 50 * 1024 * 1024;
export const MAX_BYTES = 5 * 1024 * 1024 * 1024;
export const PART_BYTES = 16 * 1024 * 1024;
export const HASH_PATTERN = /^[0-9a-f]{64}$/;

export type FileRow = {
  id: string;
  hash: string;
  original_filename: string;
  /** Other names the same file was uploaded under later. */
  other_filenames: string[];
  title: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  taken_at: string | null;
  metadata: Record<string, string | number | boolean>;
  tags: string[];
  trashed_at: string | null;
  hidden: boolean;
  created_at: string;
};

export type Collection = { id: string; name: string };

/** "this-file_name.jpg" → "This File Name". Existing capitals are kept (iPhone, NASA). */
export function titleFromFilename(filename: string): string {
  const stem = filename.replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/\.tar$/i, "");
  const words = stem.split(/[-_.+\s]+/).filter(Boolean);
  return words.map((w) => (w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(" ") || "Untitled";
}

/** Why a file of this name and size can't be uploaded, if it can't. */
export function uploadProblem(filename: string, size: number): string | null {
  const type = typeOfName(filename);
  if (!type) return "Unsupported file type";
  if (!(size > 0)) return "The file is empty";
  if (type.category === "image" && size > PROCESS_BYTES) return "Images must be 50 MB or smaller";
  if (size > MAX_BYTES) return "Files must be 5 GB or smaller";
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

/** The filename as used inside the S3 key. The untouched name is kept in the database. */
export function safeName(filename: string): string {
  const cleaned = filename.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[.-]+/, "");
  return cleaned.slice(-120) || "file";
}

export const originalKey = (hash: string, filename: string) => `files/${hash}/original/${safeName(filename)}`;
export const thumbKey = (hash: string, size: "sm" | "md") => `files/${hash}/thumb-${size}.webp`;

export type FilesView = "list" | "grid";
