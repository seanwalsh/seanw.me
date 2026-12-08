// Safe to import from both server and client code.

export const IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/webp": "WebP",
  "image/gif": "GIF",
  "image/avif": "AVIF",
};
export const ACCEPT = Object.keys(IMAGE_TYPES).join(",");
export const MAX_BYTES = 50 * 1024 * 1024;
export const HASH_PATTERN = /^[0-9a-f]{64}$/;

export type FileRow = {
  id: string;
  hash: string;
  original_filename: string;
  title: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  taken_at: string | null;
  metadata: Record<string, string | number | boolean>;
  tags: string[];
  trashed_at: string | null;
  created_at: string;
};

export type Collection = { id: string; name: string };

/** "this-file_name.jpg" → "This File Name". Existing capitals are kept (iPhone, NASA). */
export function titleFromFilename(filename: string): string {
  const stem = filename.replace(/\.[A-Za-z0-9]{1,5}$/, "");
  const words = stem.split(/[-_.+\s]+/).filter(Boolean);
  return words.map((w) => (w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(" ") || "Untitled";
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** The filename as used inside the S3 key. The untouched name is kept in the database. */
export function safeName(filename: string): string {
  const cleaned = filename.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[.-]+/, "");
  return cleaned.slice(-120) || "file";
}

export const originalKey = (hash: string, filename: string) => `files/${hash}/original/${safeName(filename)}`;
export const thumbKey = (hash: string, size: "sm" | "md") => `files/${hash}/thumb-${size}.webp`;
