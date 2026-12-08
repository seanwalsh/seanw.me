import "server-only";
import type { ListItem } from "@/components/files/file-list";
import { presignView } from "@/lib/files/s3";
import { formatBytes, isImage, thumbKey, typeOfMime, type FileRow } from "@/lib/files/shared";
import { formatDate } from "@/lib/format";

export function toListItems(rows: FileRow[], tagHref: (tag: string) => string): Promise<ListItem[]> {
  return Promise.all(
    rows.map(async (f) => ({
      id: f.id,
      title: f.title,
      originalFilename: f.original_filename,
      type: typeOfMime(f.mime_type)?.label ?? f.mime_type,
      size: formatBytes(f.size_bytes),
      dimensions: f.width ? `${f.width} × ${f.height}` : "",
      added: formatDate(f.created_at),
      tags: f.tags.map((name) => ({ name, href: tagHref(name) })),
      thumbUrl: isImage(f.mime_type) ? await presignView(thumbKey(f.hash, "sm")) : null,
    })),
  );
}
